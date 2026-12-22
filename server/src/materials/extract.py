"""Read one document and list its questions.

The document arrives on stdin and options arrive as JSON in argv[1]. One JSON object is written to
stdout. Code found in a document is only ever parsed as text. It is never run, imported or opened.
"""
import ast
import base64
import collections
import io
import json
import os
import re
import shutil
import subprocess
import sys
import zipfile

MAX_BYTES = 8 * 1024 ** 2
MAX_PAGES = 12
MAX_ITEMS = 60
MAX_TEXT = 18_000
MAX_PIXELS = 12_000_000
CODE_FILES = {'.py', '.java', '.c', '.cc', '.cpp', '.h', '.cs', '.js', '.ts'}
TEXT_FILES = CODE_FILES | {'.txt', '.md', '.json', '.csv'}
IMAGE_FILES = {'.jpg', '.jpeg', '.png', '.webp'}

TABLE = 'A table was copied as rows. Compare it with the page.'
PICTURE = 'There is a picture or diagram that text cannot show. Compare it with the page.'
COLUMNS = 'Two columns were read left to right. Check the order.'
HIDDEN = 'Hidden text was left out.'
ROTATED = 'Rotated text was left out.'
RECOGNIZED = 'The text was recognized from a picture. Check symbols, indentation and numbers.'
NO_OCR = 'Text recognition is not installed on this server. Type the question from the page.'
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


def make_page(lines, method, notes=(), image=None, unreadable=False):
    kept, size, notes = [], 0, list(notes)
    for line in lines:
        size += len(line.text) + 1
        if size > MAX_TEXT:
            notes.append(TRUNCATED)
            break
        kept.append(line)
    return {'lines': kept, 'method': method, 'notes': notes, 'image': preview(image) if image else '', 'unreadable': unreadable}


def text_lines(text, fixed=False):
    out = []
    for row in text.replace('\r\n', '\n').replace('\r', '\n').split('\n'):
        spaces = len(row) - len(row.lstrip())
        out.append(Line(row, fixed, indent=spaces * 6))
    return out


def preview(image):
    small = image.convert('RGB')
    small.thumbnail((1050, 1350))
    data = io.BytesIO()
    small.save(data, format='JPEG', quality=68)
    return base64.b64encode(data.getvalue()).decode('ascii')


def recognize(image):
    """Text from a picture, or None when no recognizer is installed."""
    program = shutil.which('tesseract')
    if not program:
        return None
    data = io.BytesIO()
    image.save(data, format='PNG')
    done = subprocess.run([program, 'stdin', 'stdout', '-l', 'eng'], input=data.getvalue(), capture_output=True, timeout=18)
    return done.stdout.decode('utf-8', 'replace')


def picture_page(image, extra=()):
    text = recognize(image)
    if text and text.strip():
        return make_page(text_lines(text), 'ocr', [*extra, RECOGNIZED], image)
    return make_page([], 'ocr', [*extra, NO_OCR if text is None else UNREADABLE], image, unreadable=True)


# --------------------------------------------------------------------------- PDF

class Piece:
    def __init__(self, box, text, line, mono=False, notes=(), table=False):
        self.x0, self.y0, self.x1, self.y1 = box
        self.text, self.line, self.mono, self.notes, self.table = text, line, mono, list(notes), table

    @property
    def middle(self):
        return (self.y0 + self.y1) / 2


def visible_pieces(page, gray, scale):
    """Spans a reader can see, and whether some text was hidden or rotated."""
    import pymupdf
    area = abs(page.rect)
    scan = any(abs(pymupdf.Rect(i['bbox'])) >= area * 0.6 for i in page.get_image_info())
    pieces, hidden, rotated, layered, number = [], False, False, False, 0

    def seen(span):
        nonlocal layered
        if span['alpha'] == 0:
            # A transparent layer over a full-page picture is the scan's own recognized text.
            layered = layered or scan
            if not scan:
                return False
        if span['size'] < 3:
            return False
        box = pymupdf.Rect(span['bbox']) * page.rotation_matrix * scale
        crop = (max(0, int(box.x0)), max(0, int(box.y0)), min(gray.width, int(box.x1) + 1), min(gray.height, int(box.y1) + 1))
        if crop[2] <= crop[0] or crop[3] <= crop[1]:
            return False
        low, high = gray.crop(crop).getextrema()
        return high - low >= 24

    for block in page.get_text('dict')['blocks']:
        for row in block.get('lines', ()):
            number += 1
            if abs(row['dir'][0]) < 0.9:
                rotated = True
                continue
            for span in row['spans']:
                if span['text'].strip() and not seen(span):
                    hidden = True
                    continue
                mono = bool(span['flags'] & 8) or bool(re.search(r'cour|mono|consol|menlo', span['font'], re.I))
                pieces.append(Piece(span['bbox'], span['text'], number, mono))
    return pieces, hidden, rotated, layered


def take_tables(page, pieces):
    """Replace the pieces inside ruled tables with rows of cells."""
    out, boxes = list(pieces), []
    for table in page.find_tables().tables:
        if table.row_count < 2 or table.col_count < 2:
            continue
        rows, used = [], set()
        for row in table.rows:
            cells = []
            for box in row.cells:
                inside = [] if box is None else [p for p in out if box[0] <= (p.x0 + p.x1) / 2 <= box[2] and box[1] <= p.middle <= box[3]]
                used.update(map(id, inside))
                cells.append(' '.join(p.text.strip() for p in sorted(inside, key=lambda p: (round(p.middle), p.x0)) if p.text.strip()))
            rows.append(' | '.join(cells))
        if not used:
            continue
        out = [p for p in out if id(p) not in used]
        height = (table.bbox[3] - table.bbox[1]) / len(rows)
        for i, text in enumerate(rows):
            top = table.bbox[1] + i * height
            out.append(Piece((table.bbox[0], top, table.bbox[2], top + height), text, f't{len(boxes)}.{i}', notes=[TABLE], table=True))
        boxes.append(table.bbox)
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


def read_pdf(raw, first, last, plain):
    import pymupdf
    from PIL import Image
    require(b'%PDF-' in raw[:1024], 'This is not a PDF file.')
    with pymupdf.open(stream=raw, filetype='pdf') as doc:
        require(not doc.needs_pass, 'Remove the password from the PDF first.')
        require(0 < len(doc) <= MAX_PAGES, f'Choose a PDF with 1 to {MAX_PAGES} pages.')
        pages = {}
        for number in range(first, min(last, len(doc)) + 1):
            page = doc[number - 1]
            scale = min(2.8, 2050 / max(1, page.rect.width, page.rect.height))
            shot = page.get_pixmap(matrix=pymupdf.Matrix(scale, scale), colorspace=pymupdf.csRGB, alpha=False)
            image = Image.frombytes('RGB', (shot.width, shot.height), shot.samples)
            pieces, hidden, rotated, layered = visible_pieces(page, image.convert('L'), scale)
            notes = [*([HIDDEN] if hidden else []), *([ROTATED] if rotated else [])]
            pictures = [tuple(i['bbox']) for i in page.get_image_info()]
            text = ''.join(p.text for p in pieces).strip()
            if (not text or (len(text) < 32 and pictures)) and (pictures or page.get_drawings()):
                pages[number] = picture_page(image, notes)
                continue
            if not text:
                # Nothing is printed here. A page that only holds hidden text still tells the host.
                pages[number] = make_page([], 'pdf-text', notes, image, unreadable=hidden)
                continue
            if plain and shutil.which('tesseract'):
                pages[number] = picture_page(image, notes)
                continue
            boxes = []
            if not plain:
                pieces, boxes = take_tables(page, pieces)
            lines = join_lines(pieces)
            gutter = None if plain else find_gutter(lines, page.rect.width)
            if gutter is not None:
                notes.append(COLUMNS)
            if layered:
                notes.append(RECOGNIZED)
                pictures = []
            inside = lambda r: any(b[0] - 2 <= r.x0 and b[1] - 2 <= r.y0 and r.x1 <= b[2] + 2 and r.y1 <= b[3] + 2 for b in boxes)
            shapes = [d['rect'] for d in page.get_drawings() if not inside(d['rect'])]
            if len(shapes) > 3:
                pictures.append((min(r.x0 for r in shapes), min(r.y0 for r in shapes), 0, 0))
            out = []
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
            pages[number] = make_page(out, 'ocr' if layered else 'pdf-text', notes, image)
        return pages


# --------------------------------------------------------------------------- pictures, Word, PowerPoint

def read_image(raw):
    from PIL import Image, ImageOps
    Image.MAX_IMAGE_PIXELS = MAX_PIXELS
    with Image.open(io.BytesIO(raw), formats=['JPEG', 'PNG', 'WEBP']) as source:
        require(source.width * source.height <= MAX_PIXELS, 'Use a picture under 12 megapixels.')
        image = ImageOps.exif_transpose(source).convert('RGB')
    image.thumbnail((2100, 2100))
    return {1: picture_page(image)}


def check_archive(raw):
    require(raw[:2] == b'PK', 'This is not a valid document.')
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        entries = archive.infolist()
        require(len(entries) < 1000 and sum(e.file_size for e in entries) < 32 * 1024 ** 2, 'This document is too large after unpacking.')
        require(not any('vbaproject' in e.filename.lower() for e in entries), 'Documents with macros are not accepted.')


def read_word(raw):
    from docx import Document
    from docx.oxml.ns import qn
    check_archive(raw)
    doc = Document(io.BytesIO(raw))
    lists, pages, state = collections.Counter(), [[]], {'hidden': False}

    def numbering(paragraph):
        """The number format and list of a paragraph, from itself or from its style."""
        for props in (paragraph._p.pPr, getattr(paragraph.style.element, 'pPr', None) if paragraph.style is not None else None):
            found = props.numPr if props is not None else None
            if found is not None and found.numId is not None and found.numId.val:
                level = found.ilvl.val if found.ilvl is not None else 0
                try:
                    root = doc.part.numbering_part.element
                    num = next(n for n in root.findall(qn('w:num')) if n.get(qn('w:numId')) == str(found.numId.val))
                    abstract = num.find(qn('w:abstractNumId')).get(qn('w:val'))
                    base = next(a for a in root.findall(qn('w:abstractNum')) if a.get(qn('w:abstractNumId')) == abstract)
                    style = next(l for l in base.findall(qn('w:lvl')) if l.get(qn('w:ilvl')) == str(level))
                    return found.numId.val, level, style.find(qn('w:numFmt')).get(qn('w:val'))
                except (StopIteration, AttributeError, KeyError, NotImplementedError):
                    return found.numId.val, level, 'bullet'
        return None

    def paragraph_text(paragraph):
        parts = []
        for run in paragraph._p.iter(qn('w:r')):
            if any(a.tag == qn('w:del') for a in run.iterancestors()):
                continue
            props = run.find(qn('w:rPr'))
            if props is not None:
                vanish, color = props.find(qn('w:vanish')), props.find(qn('w:color'))
                off = vanish is not None and vanish.get(qn('w:val')) in ('0', 'false')
                if (vanish is not None and not off) or (color is not None and (color.get(qn('w:val')) or '').upper() == 'FFFFFF'):
                    state['hidden'] = state['hidden'] or any((t.text or '').strip() for t in run.iter(qn('w:t')))
                    continue
            for node in run:
                if node.tag == qn('w:t'):
                    parts.append(node.text or '')
                elif node.tag == qn('w:tab'):
                    parts.append('    ')
                elif node.tag == qn('w:br') and node.get(qn('w:type')) == 'page' or node.tag == qn('w:lastRenderedPageBreak'):
                    if any(line.text.strip() for line in pages[-1]) or ''.join(parts).strip():
                        parts.append('\f')
                elif node.tag in (qn('w:br'), qn('w:cr')):
                    parts.append('\n')
        return ''.join(parts)

    def add(text, **more):
        for i, part in enumerate(text.split('\f')):
            if i:
                pages.append([])
            pages[-1].extend(Line(row, indent=(len(row) - len(row.lstrip())) * 6, **more) for row in part.split('\n'))

    for element in doc.iter_inner_content():
        if hasattr(element, 'rows'):
            for row in element.rows:
                cells = []
                for cell in row.cells:
                    if not cells or cell._tc is not cells[-1]._tc:
                        cells.append(cell)
                add(' | '.join(' '.join(paragraph_text(p).replace('\f', ' ').replace('\n', ' ') for p in c.paragraphs).strip() for c in cells), fixed=True, notes=[TABLE])
            continue
        text, listed = paragraph_text(element), numbering(element)
        if listed and text.strip():
            number, level, style = listed
            lists[(number, level)] += 1
            for deeper in [k for k in lists if k[0] == number and k[1] > level]:
                del lists[deeper]
            mark = f'{lists[(number, level)]}. ' if style == 'decimal' else '- '
            text = '   ' * level + mark + text
        has_picture = next(element._p.iter(qn('w:drawing'), qn('w:pict'), qn('w:object')), None) is not None
        add(text, notes=[PICTURE] if has_picture else [])
    require(len(pages) <= MAX_PAGES, f'Choose a document with 1 to {MAX_PAGES} pages.')
    notes = [HIDDEN] if state['hidden'] else []
    return {i: make_page(lines, 'document', notes) for i, lines in enumerate(pages, 1)}


def read_slides(raw):
    from pptx import Presentation
    check_archive(raw)
    slides = list(Presentation(io.BytesIO(raw)).slides)
    require(0 < len(slides) <= MAX_PAGES, f'Choose a presentation with 1 to {MAX_PAGES} slides.')

    def shapes_in(group):
        for shape in sorted(group, key=lambda s: (not getattr(s, 'is_placeholder', False) or s.placeholder_format.type not in (1, 3), s.top or 0, s.left or 0)):
            if shape.shape_type == 6:
                yield from shapes_in(shape.shapes)
            else:
                yield shape

    pages = {}
    for number, slide in enumerate(slides, 1):
        lines, notes = [], []
        if slide._element.get('show') in ('0', 'false'):
            pages[number] = make_page([], 'slides', [HIDDEN], unreadable=False)
            continue
        for shape in shapes_in(slide.shapes):
            if shape._element.xpath('.//p:cNvPr[@hidden="1" or @hidden="true"]'):
                notes.append(HIDDEN)
            elif getattr(shape, 'has_table', False) and shape.has_table:
                lines.extend(Line(' | '.join(c.text.replace('\n', ' ') for c in row.cells), True, [TABLE]) for row in shape.table.rows)
            elif shape.has_text_frame:
                if shape.text_frame.text.strip():
                    lines.extend(text_lines(shape.text_frame.text.replace('\v', '\n')))
                    lines.append(Line(''))
            else:
                (lines[-1].notes if lines else notes).append(PICTURE)
        if slide.has_notes_slide and slide.notes_slide.notes_text_frame is not None and slide.notes_slide.notes_text_frame.text.strip():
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


def read(raw, ext, first=1, last=MAX_PAGES, plain=False):
    """Pages by number. `plain` reads a PDF again without columns and tables, or from its picture."""
    require(0 < len(raw) <= MAX_BYTES, 'Each source can be up to 8 MB and cannot be empty.')
    if ext == '.pdf':
        return read_pdf(raw, first, last, plain)
    if ext in IMAGE_FILES:
        pages = read_image(raw)
    elif ext == '.docx':
        pages = read_word(raw)
    elif ext == '.pptx':
        pages = read_slides(raw)
    else:
        require(ext in TEXT_FILES, 'This file type is not supported.')
        pages = read_text(raw, ext in CODE_FILES)
    return {n: p for n, p in pages.items() if first <= n <= last}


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

def limit_resources():
    if sys.platform.startswith('linux'):
        import resource
        resource.setrlimit(resource.RLIMIT_AS, (1024 ** 3, 1024 ** 3))
        resource.setrlimit(resource.RLIMIT_CPU, (40, 41))
        resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
        resource.setrlimit(resource.RLIMIT_FSIZE, (0, 0))


def describe(raw, ext, first=1, last=MAX_PAGES, plain=False):
    pages = read(raw, ext, first, last, plain)
    items = split(pages)
    if ext == '.py':
        for item in items:
            item.update(python_check(item['text'], whole=True))
    return {
        'pages': [{'number': n, 'text': '\n'.join(l.text for l in p['lines']), 'image': p['image'], 'notes': p['notes']} for n, p in pages.items()],
        'items': items,
    }


def main():
    # Document libraries sometimes print advice. Only the result may reach the real output.
    output = os.fdopen(os.dup(1), 'wb')
    os.dup2(2, 1)
    try:
        limit_resources()
        options = json.loads(sys.argv[1])
        result = describe(sys.stdin.buffer.read(MAX_BYTES + 1), options['ext'], options['first'], options['last'], options['plain'])
    except Rejected as error:
        result = {'error': str(error)}
    except Exception:
        result = {'error': 'This file could not be read safely. Check its format, or paste the text.'}
    output.write(json.dumps(result, ensure_ascii=True).encode('ascii'))
    output.flush()


if __name__ == '__main__':
    main()
