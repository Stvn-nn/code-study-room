"""Turn one document into questions. This runs in the host's own browser, inside documentWorker.js.

PDF pages and pictures arrive already measured by pdfPages.js. Word, PowerPoint and text files arrive
as bytes. Only Python's standard library is used. Code found in a document is only ever parsed as text.
It is never run, imported or opened.
"""
import ast
import collections
import io
import json
import posixpath
import re
import zipfile
from xml.etree import ElementTree

MAX_BYTES = 8 * 1024 ** 2
MAX_PAGES = 12
MAX_ITEMS = 60
MAX_TEXT = 18_000

TABLE = 'A table was copied as rows. Compare it with the page.'
PICTURE = 'There is a picture or diagram that text cannot show. Compare it with the page.'
COLUMNS = 'Two columns were read left to right. Check the order.'
HIDDEN = 'Hidden text was left out.'
ROTATED = 'Rotated text was left out.'
RECOGNIZED = 'The text was recognized from a picture. Check symbols, indentation and numbers.'
UNREADABLE = 'No readable text was found. Type the question from the page.'
TRUNCATED = 'The page is longer than this room accepts, so the end is missing.'
GAP_BEFORE = 'This may continue from a page that could not be read.'
GAP_AFTER = 'This may continue on a page that could not be read.'


class Rejected(ValueError):
    """The message is safe to show to the host."""


def require(ok, message):
    if not ok:
        raise Rejected(message)


# --------------------------------------------------------------------------- pages

class Line:
    """One line of text. `fixed` lines never start a question. `indent` is the distance from the margin."""

    def __init__(self, text, fixed=False, notes=(), indent=0):
        self.text, self.fixed, self.notes, self.indent = text.rstrip(), fixed, list(notes), indent


def make_page(lines, method, notes=(), unreadable=False):
    kept, size, notes = [], 0, list(notes)
    for line in lines:
        size += len(line.text) + 1
        if size > MAX_TEXT:
            notes.append(TRUNCATED)
            break
        kept.append(line)
    return {'lines': kept, 'method': method, 'notes': notes, 'unreadable': unreadable}


def text_lines(text, fixed=False):
    out = []
    for row in text.replace('\r\n', '\n').replace('\r', '\n').split('\n'):
        spaces = len(row) - len(row.lstrip())
        out.append(Line(row, fixed, indent=spaces * 6))
    return out


def picture_page(text, extra=()):
    """A page known only as a picture. `text` is what the recognizer saw in it."""
    if text and text.strip():
        return make_page(text_lines(text), 'ocr', [*extra, RECOGNIZED])
    return make_page([], 'ocr', [*extra, UNREADABLE], unreadable=True)


# --------------------------------------------------------------------------- PDF

class Piece:
    def __init__(self, box, text, line, mono=False, notes=(), table=False):
        self.x0, self.y0, self.x1, self.y1 = box
        self.text, self.line, self.mono, self.notes, self.table = text, line, mono, list(notes), table

    @property
    def middle(self):
        return (self.y0 + self.y1) / 2


def spread(values, slack=3):
    """The distinct positions in a list, with nearly equal ones taken together."""
    out = []
    for value in sorted(values):
        if not out or value - out[-1] > slack:
            out.append(value)
    return out


def find_tables(rules):
    """Tables drawn with lines. Each is a box and rows of cell boxes. `rules` are straight lines."""
    across = [r for r in rules if r[3] - r[1] < 3 and r[2] - r[0] > 8]
    down = [r for r in rules if r[2] - r[0] < 3 and r[3] - r[1] > 5]
    lines = [(r, True) for r in across] + [(r, False) for r in down]
    if len(across) < 2 or len(down) < 2 or len(lines) > 1500:
        return []
    group = list(range(len(lines)))

    def root(i):
        while group[i] != i:
            group[i] = group[group[i]]
            i = group[i]
        return i

    for i, (a, _) in enumerate(lines):
        for j in range(i):
            b = lines[j][0]
            if a[0] <= b[2] + 3 and b[0] <= a[2] + 3 and a[1] <= b[3] + 3 and b[1] <= a[3] + 3:
                group[root(i)] = root(j)
    found = []
    for name in sorted({root(i) for i in range(len(lines))}):
        rows = [r for i, (r, flat) in enumerate(lines) if flat and root(i) == name]
        walls = [r for i, (r, flat) in enumerate(lines) if not flat and root(i) == name]
        ys = spread([r[1] for r in rows])
        if len(ys) < 3 or len(spread([r[0] for r in walls])) < 3:
            continue
        cells = []
        for top, bottom in zip(ys, ys[1:]):
            middle = (top + bottom) / 2
            # A wall that stops short of this row does not divide it, so merged cells stay whole.
            xs = spread([r[0] for r in walls if r[1] <= middle <= r[3]])
            cells.append([(left, top, right, bottom) for left, right in zip(xs, xs[1:])])
        if max(map(len, cells)) < 2:
            continue
        found.append(((min(r[0] for r in rows), ys[0], max(r[2] for r in rows), ys[-1]), cells))
    return found


def take_tables(rules, pieces):
    """Replace the pieces inside ruled tables with rows of cells."""
    out, boxes = list(pieces), []
    for box, cells in find_tables(rules):
        rows, used = [], set()
        for row in cells:
            texts = []
            for left, top, right, bottom in row:
                inside = [p for p in out if left <= (p.x0 + p.x1) / 2 <= right and top <= p.middle <= bottom]
                used.update(map(id, inside))
                texts.append(' '.join(p.text.strip() for p in sorted(inside, key=lambda p: (round(p.middle), p.x0)) if p.text.strip()))
            rows.append((row, ' | '.join(texts)))
        if not used:
            continue
        out = [p for p in out if id(p) not in used]
        for i, (row, text) in enumerate(rows):
            if row:
                out.append(Piece((box[0], row[0][1], box[2], row[0][3]), text, f't{len(boxes)}.{i}', notes=[TABLE], table=True))
        boxes.append(box)
    return out, boxes


def join_lines(pieces):
    """One piece per printed line, in the order the document stores its spans."""
    groups = collections.OrderedDict()
    for p in pieces:
        groups.setdefault(p.line, []).append(p)
    out = []
    for group in groups.values():
        text = ''.join(p.text for p in group)
        if text.strip():
            box = (min(p.x0 for p in group), min(p.y0 for p in group), max(p.x1 for p in group), max(p.y1 for p in group))
            out.append(Piece(box, text, group[0].line, group[0].mono, group[0].notes, group[0].table))
    return out


def find_gutter(lines, width):
    """The x position of an empty channel between two columns, or None."""
    best = None
    for step in range(30, 71):
        x = width * step / 100
        left = [l for l in lines if l.x1 <= x]
        right = [l for l in lines if l.x0 >= x]
        if len(left) < 2 or len(right) < 2 or len(left) + len(right) < len(lines) * 0.6:
            continue
        if min(max(l.y1 for l in left), max(l.y1 for l in right)) <= max(min(l.y0 for l in left), min(l.y0 for l in right)):
            continue
        gap = min(l.x0 for l in right) - max(l.x1 for l in left)
        if gap >= 8 and (best is None or (len(left) + len(right), gap) > best[0]):
            best = ((len(left) + len(right), gap), x, left, right)
    if best is None:
        return None
    _, x, left, right = best
    # Short values beside each other on the same baselines are a table without rules, not two columns.
    paired = sum(any(abs(l.middle - r.middle) < 3 for r in right) for l in left)
    lengths = sorted(len(l.text.strip()) for l in left + right)
    starts = any(NAMED.match(l.text.strip()) or NUMBERED.match(l.text.strip()) for l in right)
    if paired >= len(left) * 0.9 and lengths[len(lengths) // 2] < 14 and not starts:
        return None
    return x


def in_reading_order(lines, gutter):
    """Groups of lines, each with its own left margin. Full-width lines separate column groups."""
    lines = sorted(lines, key=lambda l: (l.y0, l.x0))
    if gutter is None:
        return [lines]
    groups, left, right = [], [], []

    def flush():
        groups.extend(g for g in (list(left), list(right)) if g)
        left.clear()
        right.clear()

    for line in lines:
        if line.x1 <= gutter:
            left.append(line)
        elif line.x0 >= gutter:
            right.append(line)
        else:
            flush()
            groups.append([line])
    flush()
    return groups


def print_rows(group, pictures):
    """Join pieces on one baseline, keep code indentation, and keep paragraph breaks."""
    rows = []
    for piece in sorted(group, key=lambda p: p.middle):
        if rows and not piece.table and abs(piece.middle - rows[-1][0].middle) < 0.4 * min(piece.y1 - piece.y0, rows[-1][0].y1 - rows[-1][0].y0):
            rows[-1].append(piece)
        else:
            rows.append([piece])
    margin = min(p.x0 for p in group)
    code_margin = min((p.x0 for p in group if p.mono), default=margin)
    out, previous = [], None
    for row in rows:
        row.sort(key=lambda p: p.x0)
        first = row[0]
        text = first.text
        if first.mono and len(text):
            text = ' ' * round((first.x0 - code_margin) / max(1, (first.x1 - first.x0) / len(text))) + text
        for before, piece in zip(row, row[1:]):
            text += ('  ' if piece.x0 - before.x1 > 6 else '' if text.endswith(' ') or piece.x0 - before.x1 < 1 else ' ') + piece.text
        if previous and first.y0 - previous.y1 > 0.7 * (first.y1 - first.y0) and not first.table:
            out.append(Line(''))
        notes = [n for p in row for n in p.notes]
        for picture in [p for p in pictures if p[1] < first.y0 and previous is not None and p[1] >= previous.y0]:
            out[-1].notes.append(PICTURE)
            pictures.remove(picture)
        out.append(Line(text, first.table, notes, first.x0 - margin))
        previous = first
    return out


def read_pdf(found, plain):
    """`found` holds the measured pages: text pieces, straight lines, shapes and pictures, or recognized text."""
    pages = {}
    for page in found:
        notes = [*([HIDDEN] if page['hidden'] else []), *([ROTATED] if page['rotated'] else [])]
        if page['picture']:
            pages[page['number']] = picture_page(page['recognized'], notes)
            continue
        pieces = [Piece(p['box'], p['text'], p['line'], p['mono']) for p in page['pieces']]
        if not pieces:
            # Nothing is printed here. A page that only holds hidden text still tells the host.
            pages[page['number']] = make_page([], 'pdf-text', notes, unreadable=page['hidden'])
            continue
        pictures = [tuple(p) for p in page['pictures']]
        boxes = []
        if not plain:
            pieces, boxes = take_tables(page['rules'], pieces)
        lines = join_lines(pieces)
        gutter = None if plain else find_gutter(lines, page['width'])
        if gutter is not None:
            notes.append(COLUMNS)
        if page['layered']:
            notes.append(RECOGNIZED)
            pictures = []
        inside = lambda r: any(b[0] - 2 <= r[0] and b[1] - 2 <= r[1] and r[2] <= b[2] + 2 and r[3] <= b[3] + 2 for b in boxes)
        shapes = [r for r in page['shapes'] if not inside(r)]
        if len(shapes) > 3:
            pictures.append((min(r[0] for r in shapes), min(r[1] for r in shapes), 0, 0))
        out, out_bottom = [], 0
        for group in in_reading_order(lines, gutter):
            rows = print_rows(group, pictures)
            if out and rows and group[0].table is False:
                gap = group[0].y0 - out_bottom
                if gap < 0 or gap > 8:
                    out.append(Line(''))
            out.extend(rows)
            out_bottom = max(p.y1 for p in group)
        if pictures and out:
            # A picture below or beside all text belongs to the last question that starts above it.
            out[-1].notes.append(PICTURE)
        pages[page['number']] = make_page(out, 'ocr' if page['layered'] else 'pdf-text', notes)
    return pages


# --------------------------------------------------------------------------- Word and PowerPoint

def name_of(element):
    """The name without its namespace. Word and PowerPoint write the same names in two sets of namespaces."""
    return element.tag.rpartition('}')[2] if isinstance(element.tag, str) else ''


def value(element, wanted='val'):
    if element is None:
        return None
    return next((v for k, v in element.attrib.items() if k.rpartition('}')[2] == wanted), None)


def child(element, *path):
    for wanted in path:
        element = next((e for e in element if name_of(e) == wanted), None) if element is not None else None
    return element


def children(element, wanted):
    return [e for e in element if name_of(e) == wanted] if element is not None else []


def inside_of(element, wanted):
    return (e for e in element.iter() if name_of(e) == wanted)


class Package:
    """The parts of a Word or PowerPoint file."""

    def __init__(self, raw):
        require(raw[:2] == b'PK', 'This is not a valid document.')
        self.archive = zipfile.ZipFile(io.BytesIO(raw))
        entries = self.archive.infolist()
        require(len(entries) < 1000 and sum(e.file_size for e in entries) < 32 * 1024 ** 2, 'This document is too large after unpacking.')
        require(not any('vbaproject' in e.filename.lower() for e in entries), 'Documents with macros are not accepted.')
        self.names = {e.filename for e in entries}

    def xml(self, part):
        body = self.archive.read(part)
        # Office never writes a DOCTYPE. One could define entities that grow without end.
        require(b'<!DOCTYPE' not in body, 'This is not a valid document.')
        return ElementTree.fromstring(body)

    def links(self, part):
        """The parts that a part refers to: id to (kind, name)."""
        folder, name = posixpath.split(part)
        rels = posixpath.join(folder, '_rels', f'{name}.rels')
        if rels not in self.names:
            return {}
        out = {}
        for link in self.xml(rels):
            if link.get('TargetMode') == 'External':
                continue
            target = link.get('Target', '')
            path = target[1:] if target.startswith('/') else posixpath.normpath(posixpath.join(folder, target))
            out[link.get('Id')] = (link.get('Type', '').rpartition('/')[2], path)
        return out

    def linked(self, part, kind):
        """The first part of one kind that a part refers to, or None."""
        return next((path for found, path in self.links(part).values() if found == kind and path in self.names), None)


def list_styles(package, main):
    """Two lookups: a paragraph style to its own numbering, and a list with a level to its number format."""
    styles, formats = {}, {}
    part = package.linked(main, 'styles')
    for style in children(package.xml(part), 'style') if part else []:
        styles[value(style, 'styleId')] = child(style, 'pPr', 'numPr')
        if value(style, 'type') == 'paragraph' and value(style, 'default') in ('1', 'true'):
            styles[None] = styles[value(style, 'styleId')]
    part = package.linked(main, 'numbering')
    if part:
        root = package.xml(part)
        kinds = {
            value(a, 'abstractNumId'): {value(l, 'ilvl'): value(child(l, 'numFmt')) for l in children(a, 'lvl')} for a in children(root, 'abstractNum')
        }
        for number in children(root, 'num'):
            formats[value(number, 'numId')] = kinds.get(value(child(number, 'abstractNumId')), {})
    return styles, formats


def read_word(raw):
    package = Package(raw)
    main = package.linked('', 'officeDocument')
    require(main, 'This is not a valid document.')
    styles, formats = list_styles(package, main)
    lists, pages, state = collections.Counter(), [[]], {'hidden': False}

    def numbering(paragraph):
        """The list, level and number format of a paragraph, from itself or from its style."""
        props = child(paragraph, 'pPr')
        for found in (child(props, 'numPr'), styles.get(value(child(props, 'pStyle')))):
            number = value(child(found, 'numId'))
            if number and number != '0':
                level = value(child(found, 'ilvl')) or '0'
                return number, int(level), formats.get(number, {}).get(level) or 'bullet'
        return None

    def runs(element):
        for part in element:
            name = name_of(part)
            # Deleted and moved text is still stored. A fallback repeats what stands beside it.
            if name in ('del', 'moveFrom', 'Fallback'):
                continue
            if name == 'r':
                yield part
            yield from runs(part)

    def paragraph_text(paragraph):
        parts = []
        for run in runs(paragraph):
            props = child(run, 'rPr')
            vanish, color = child(props, 'vanish'), child(props, 'color')
            if (vanish is not None and value(vanish) not in ('0', 'false')) or (value(color) or '').upper() == 'FFFFFF':
                state['hidden'] = state['hidden'] or any((t.text or '').strip() for t in inside_of(run, 't'))
                continue
            for node in run:
                name = name_of(node)
                if name == 't':
                    parts.append(node.text or '')
                elif name == 'tab':
                    parts.append('    ')
                elif name == 'br' and value(node, 'type') == 'page' or name == 'lastRenderedPageBreak':
                    if any(line.text.strip() for line in pages[-1]) or ''.join(parts).strip():
                        parts.append('\f')
                elif name in ('br', 'cr'):
                    parts.append('\n')
        return ''.join(parts)

    def add(text, **more):
        for i, part in enumerate(text.split('\f')):
            if i:
                pages.append([])
            pages[-1].extend(Line(row, indent=(len(row) - len(row.lstrip())) * 6, **more) for row in part.split('\n'))

    def add_table(table):
        above = {}
        for row in children(table, 'tr'):
            cells, column = [], 0
            for cell in children(row, 'tc'):
                props = child(cell, 'tcPr')
                merged = child(props, 'vMerge')
                if merged is not None and value(merged) != 'restart':
                    text = above.get(column, '')
                else:
                    text = ' '.join(paragraph_text(p).replace('\f', ' ').replace('\n', ' ') for p in children(cell, 'p')).strip()
                above[column] = text
                cells.append(text)
                column += int(value(child(props, 'gridSpan')) or 1)
            add(' | '.join(cells), fixed=True, notes=[TABLE])

    def add_blocks(parent):
        for element in parent:
            name = name_of(element)
            if name == 'tbl':
                add_table(element)
            elif name in ('sdt', 'sdtContent'):
                add_blocks(element)
            elif name == 'p':
                text, listed = paragraph_text(element), numbering(element)
                if listed and text.strip():
                    number, level, style = listed
                    lists[(number, level)] += 1
                    for deeper in [k for k in lists if k[0] == number and k[1] > level]:
                        del lists[deeper]
                    mark = f'{lists[(number, level)]}. ' if style == 'decimal' else '- '
                    text = '   ' * level + mark + text
                add(text, notes=[PICTURE] if any(name_of(e) in ('drawing', 'pict', 'object') for e in element.iter()) else [])

    body = child(package.xml(main), 'body')
    require(body is not None, 'This is not a valid document.')
    add_blocks(body)
    require(len(pages) <= MAX_PAGES, f'Choose a document with 1 to {MAX_PAGES} pages.')
    notes = [HIDDEN] if state['hidden'] else []
    return {i: make_page(lines, 'document', notes) for i, lines in enumerate(pages, 1)}


SHAPES = {'sp', 'grpSp', 'graphicFrame', 'pic', 'cxnSp', 'contentPart'}


def placeholder(shape):
    """The placeholder mark of a slide shape: its kind and its number, or None."""
    mark = next(inside_of(shape, 'ph'), None) if name_of(shape) != 'grpSp' else None
    return None if mark is None else (mark.get('type', 'obj'), mark.get('idx', '0'))


def shape_text(shape):
    out = []
    for paragraph in children(child(shape, 'txBody'), 'p'):
        parts = []
        for part in paragraph:
            if name_of(part) in ('r', 'fld'):
                parts.append(''.join(t.text or '' for t in children(part, 't')))
            elif name_of(part) == 'br':
                parts.append('\n')
        out.append(''.join(parts))
    return '\n'.join(out)


def read_slides(raw):
    package = Package(raw)
    main = package.linked('', 'officeDocument')
    require(main, 'This is not a valid document.')
    links = package.links(main)
    slides = [next(links[v][1] for v in s.attrib.values() if v in links) for s in children(child(package.xml(main), 'sldIdLst'), 'sldId')]
    require(0 < len(slides) <= MAX_PAGES, f'Choose a presentation with 1 to {MAX_PAGES} slides.')

    def tree(part):
        return child(package.xml(part), 'cSld', 'spTree')

    def shapes_of(parent):
        for part in parent:
            if name_of(part) == 'AlternateContent':
                yield from shapes_of(next(iter(part), ()))
            elif name_of(part) in SHAPES:
                yield part

    def place(shape):
        frame = next((e for e in shape if name_of(e) == 'xfrm'), None)
        frame = frame if frame is not None else child(shape, 'grpSpPr' if name_of(shape) == 'grpSp' else 'spPr', 'xfrm')
        at = child(frame, 'off')
        return None if at is None else (int(at.get('y', 0)), int(at.get('x', 0)))

    def ordered(parent, places):
        """Shapes from top to bottom with the title first. One without a place takes that of its layout."""
        def key(shape):
            mark = placeholder(shape)
            at = place(shape) or (places.get(mark[1]) or places.get(mark[0]) if mark else None) or (0, 0)
            return (not mark or mark[0] not in ('title', 'ctrTitle'), *at)
        for shape in sorted(shapes_of(parent), key=key):
            if name_of(shape) == 'grpSp':
                yield from ordered(shape, places)
            else:
                yield shape

    pages = {}
    for number, part in enumerate(slides, 1):
        slide = package.xml(part)
        lines, notes, places = [], [], {}
        if slide.get('show') in ('0', 'false'):
            pages[number] = make_page([], 'slides', [HIDDEN])
            continue
        layout = package.linked(part, 'slideLayout')
        master = package.linked(layout, 'slideMaster') if layout else None
        for source, by in ((master, 0), (layout, 1)):
            for shape in shapes_of(tree(source)) if source else ():
                mark = placeholder(shape)
                if mark and place(shape):
                    places[mark[by]] = place(shape)
        for shape in ordered(child(slide, 'cSld', 'spTree'), places):
            table = next(inside_of(shape, 'tbl'), None)
            if any(e.get('hidden') in ('1', 'true') for e in inside_of(shape, 'cNvPr')):
                notes.append(HIDDEN)
            elif table is not None:
                lines.extend(Line(' | '.join(shape_text(c).replace('\n', ' ') for c in children(row, 'tc')), True, [TABLE]) for row in children(table, 'tr'))
            elif name_of(shape) == 'sp':
                if shape_text(shape).strip():
                    lines.extend(text_lines(shape_text(shape)))
                    lines.append(Line(''))
            else:
                (lines[-1].notes if lines else notes).append(PICTURE)
        spoken = package.linked(part, 'notesSlide')
        if spoken and any((placeholder(s) or ('',))[0] == 'body' and shape_text(s).strip() for s in shapes_of(tree(spoken))):
            notes.append('Speaker notes were left out.')
        empty = not any(line.text.strip() for line in lines)
        pages[number] = make_page(lines, 'slides', notes, unreadable=empty and PICTURE in notes)
    return pages


def read_text(raw, code):
    try:
        text = raw.decode('utf-8-sig')
    except UnicodeDecodeError:
        raise Rejected('Save the text as UTF-8 first.') from None
    require('\0' not in text, 'This is not a text file.')
    require(len(text) <= MAX_TEXT, f'Use up to {MAX_TEXT:,} characters of text.')
    return {1: make_page(text_lines(text, fixed=code), 'text')}


# --------------------------------------------------------------------------- questions

NAMED = re.compile(r'^(?:#{1,4}\s*)?(?:\*\*)?(?:question|problem|exercise|task|q)\s*\.?\s*(\d{1,3})(?![\w])', re.I)
NUMBERED = re.compile(r'^(?:#{1,4}\s*)?(?:\*\*)?(\d{1,3})[.)]\s+\S')
KEY = re.compile(r'^(?:#{1,4}\s*)?(?:\*\*)?(?:answer key|answers|(?:sample |model )?solutions|model answers|solution key|marking (?:scheme|guide)|(?:grading )?rubric)(?:\*\*)?\s*:?(?:\*\*)?$', re.I)
PAGE_NUMBER = re.compile(r'^[-– ]*page\s+\d+(?:\s*(?:of|/)\s*\d+)?[-– ]*$|^[-– ]+\d{1,3}[-– ]+$', re.I)
RULE = re.compile(r"\b(must|only|do not|don.t|without|forbidden|may not|never)\b", re.I)


def repeated_edges(pages):
    """Headers and footers: the same text, ignoring its digits, at the edge of two or more pages."""
    shape = lambda text: re.sub(r'\d+', '#', text.strip()).lower()
    counts = collections.Counter()
    for page in pages.values():
        rows = [l for l in page['lines'] if l.text.strip()]
        counts.update({shape(l.text) for l in rows[:2] + rows[-2:]})
    drop = set()
    for number, page in pages.items():
        rows = [l for l in page['lines'] if l.text.strip()]
        for line in rows[:2] + rows[-2:]:
            text = line.text.strip()
            running = counts[shape(text)] >= 2 and len(text) < 90 and not RULE.search(text) and not NAMED.match(text) and not NUMBERED.match(text) and re.search(r'[a-z]{3}', text, re.I)
            if running or PAGE_NUMBER.match(text) or (line in (rows[0], rows[-1]) and len(pages) > 1 and text == str(number)):
                drop.add(id(line))
    return drop


def split(pages):
    """Questions with the pages they start and end on."""
    drop = repeated_edges(pages) if all(p['method'] in ('pdf-text', 'ocr', 'document') for p in pages.values()) else set()
    fenced, named = False, False
    for page in pages.values():
        for line in page['lines']:
            if line.text.lstrip().startswith('```'):
                fenced = not fenced
            elif not fenced and not line.fixed and NAMED.match(line.text.strip()):
                named = True
    items, current = [], None
    last, before_key, nested, base, answers, fenced, gap, skipped = 0, 0, 0, None, False, False, False, False

    def open_item(page):
        return {'lines': [], 'start': page, 'end': page, 'notes': [], 'methods': [], 'answers': answers}

    def close():
        nonlocal current
        if current and any(l.strip() for l in current['lines']):
            items.append(current)
        current = None

    for number, page in pages.items():
        if page['unreadable']:
            if current:
                current['notes'].append(GAP_AFTER)
            close()
            items.append({**open_item(number), 'notes': list(page['notes']), 'methods': [page['method']]})
            gap = skipped = True
            continue
        for line in page['lines']:
            text = line.text.strip()
            if id(line) in drop and not fenced:
                continue
            if text.startswith('```'):
                fenced = not fenced
            elif text and not fenced and not line.fixed:
                if KEY.match(text):
                    close()
                    # Answers count from 1 again.
                    before_key, last, nested, answers = max(before_key, last), 0, 0, True
                    continue
                match = NAMED.match(text) if named else NUMBERED.match(text)
                if match:
                    n = int(match[1])
                    inside = not named and base is not None and line.indent > base + 10
                    # Numbers may jump after a page that could not be read.
                    follows = (n == last + 1 or (skipped and n > last)) and not (nested and n == nested + 1)
                    # The question after the last one before the key ends the key.
                    resumes = answers and n == before_key + 1 and n != last + 1
                    if named or base is None or ((follows or resumes) and not inside):
                        answers = answers and not resumes
                        close()
                        last, nested, gap, skipped = n, 0, False, False
                        base = line.indent if base is None else base
                    else:
                        nested = n
            if current is None:
                if not text:
                    continue
                current = open_item(number)
                current['numbered'] = bool(NAMED.match(text) if named else NUMBERED.match(text))
                if gap:
                    current['notes'].append(GAP_BEFORE)
                    gap = False
            current['lines'].append(line.text)
            if text:
                current['end'] = number
            current['notes'].extend(line.notes)
            if page['method'] not in current['methods']:
                current['methods'].append(page['method'])
    close()
    require(items, 'No text or questions were found in this file.')
    require(len(items) <= MAX_ITEMS, f'Choose a source with up to {MAX_ITEMS} questions.')
    out = []
    numbered = any(i.get('numbered') for i in items)
    for item in items:
        notes = list(item['notes'])
        for number in range(item['start'], item['end'] + 1):
            notes.extend(pages[number]['notes'] if number in pages else [])
        method = 'ocr' if 'ocr' in item['methods'] else item['methods'][0]
        text = '\n'.join(item['lines']).strip('\n')
        if '```' not in text:
            text = re.sub(r'\n{3,}', '\n\n', text)
        # Text before the first numbered question is a title or general instructions.
        heading = numbered and item is items[0] and not item.get('numbered') and bool(text)
        out.append({'text': text, 'startPage': item['start'], 'endPage': item['end'], 'method': method,
                    'notes': list(dict.fromkeys(notes)), 'answers': item['answers'], 'heading': heading, **python_check(text)})
    return out


# --------------------------------------------------------------------------- Python syntax, read only

def add_colon(source):
    """The source with one missing block colon added, only when the complete result then parses."""
    try:
        ast.parse(source)
        return None
    except SyntaxError as error:
        if "expected ':'" not in (error.msg or '') or not error.lineno:
            return None
        lines = source.split('\n')
        at = error.lineno - 1
        if at >= len(lines) or not re.match(r'\s*(?:def|if|elif|else|while|for|class|with|try|except|finally)\b', lines[at]):
            return None
        code, mark, comment = lines[at].partition('#')
        if code.rstrip().endswith(':'):
            return None
        lines[at] = code.rstrip() + ':' + (f'  {mark}{comment}' if mark else '')
        fixed = '\n'.join(lines)
        try:
            ast.parse(fixed)
        except (SyntaxError, ValueError, RecursionError, MemoryError):
            return None
        return fixed
    except (ValueError, RecursionError, MemoryError):
        return None


def python_check(text, whole=False):
    """`fix` is the text with a missing colon added. `broken` means a Python block does not parse."""
    blocks = re.findall(r'```(?:python|py)[ \t]*\n(.*?)\n[ \t]*```', text, re.S | re.I)
    if whole:
        source = text
    elif len(blocks) == 1:
        source = blocks[0]
    elif not blocks and '```' not in text:
        found = re.search(r'(?m)^(?:def|class|if|for|while) [^\n]+(?:\n(?:[ \t]+[^\n]+|(?=\n)))+', text)
        source = found.group() if found else ''
    else:
        source = ''
    if not source.strip() or len(source) > 12_000:
        return {'fix': None, 'broken': False}
    fixed = add_colon(source)
    if fixed is not None and text.count(source) == 1:
        return {'fix': text.replace(source, fixed, 1), 'broken': True}
    # An unfenced block may only look like Python, so it is not reported as broken.
    if not whole and not blocks:
        return {'fix': None, 'broken': False}
    try:
        ast.parse(source)
        return {'fix': None, 'broken': False}
    except (SyntaxError, ValueError, RecursionError, MemoryError):
        return {'fix': None, 'broken': True}


# --------------------------------------------------------------------------- entry

def read(kind, given, first, last, plain):
    if kind == 'pdf':
        return read_pdf(given, plain)
    if kind == 'image':
        return {1: picture_page(given)}
    raw = bytes(given)
    require(0 < len(raw) <= MAX_BYTES, 'Each source can be up to 8 MB and cannot be empty.')
    if kind == 'word':
        pages = read_word(raw)
    elif kind == 'slides':
        pages = read_slides(raw)
    else:
        pages = read_text(raw, kind == 'code')
    return {n: p for n, p in pages.items() if first <= n <= last}


def describe(kind, given, options):
    """The result as JSON: pages and questions, or an error that is safe to show to the host."""
    options = json.loads(options)
    try:
        pages = read(kind, json.loads(given) if kind in ('pdf', 'image') else given, options['first'], options['last'], options['plain'])
        items = split(pages)
        if options['python']:
            for item in items:
                item.update(python_check(item['text'], whole=True))
        return json.dumps({
            'pages': [{'number': n, 'text': '\n'.join(l.text for l in p['lines']), 'notes': p['notes']} for n, p in pages.items()],
            'items': items,
        })
    except Rejected as error:
        return json.dumps({'error': str(error)})
    except Exception:
        return json.dumps({'error': 'This file could not be read safely. Check its format, or paste the text.'})
