"""Create the documents used by the material tests. Prints one JSON object: file name to base64."""
import base64
import io
import json
import zipfile

import pymupdf
from docx import Document
from docx.oxml import OxmlElement
from docx.shared import RGBColor
from PIL import Image, ImageDraw, ImageFont
from pptx import Presentation
from pptx.util import Inches

files = {}


def pdf(name, draw, pages=1, **save):
    doc = pymupdf.open()
    for number in range(1, pages + 1):
        draw(doc.new_page(), number)
    files[name] = doc.tobytes(**save)


def exam(page, number):
    page.insert_text((60, 40), 'COMP 163 Exam review', fontsize=9)
    page.insert_text((290, 800), f'Page {number} of 2', fontsize=9)
    if number == 1:
        page.insert_text((60, 90), '1. Read two integers a and b, one per line.\nPrint their sum on one line.')
    else:
        page.insert_text((60, 90), 'Do not use the sum function.')
        page.insert_text((60, 150), '2. Read a list of integers.\nPrint the largest one.')


def columns(page, _):
    page.insert_text((60, 60), 'Review sheet for the second midterm: loops, lists and simple functions, spring', fontsize=13)
    page.insert_text((60, 110), '1. Read n and print\nevery number from\n1 through n.')
    page.insert_text((60, 230), '2. Read a word and\nprint it backwards\nin upper case.')
    page.insert_text((330, 110), '3. Read a list and\nprint how many values\nare negative.')
    page.insert_text((330, 230), '4. Read a sentence and\nprint its longest word\non one line.')


def table(page, _):
    page.insert_text((60, 60), '1. Print the total for each shop.')
    rows = [['Shop', 'Items', 'Price'], ['North', '3', '5'], ['South', '2', '9']]
    for i in range(4):
        page.draw_line((60, 90 + i * 24), (360, 90 + i * 24))
        page.draw_line((60 + i * 100, 90), (60 + i * 100, 162))
    for r, row in enumerate(rows):
        for c, cell in enumerate(row):
            page.insert_text((66 + c * 100, 106 + r * 24), cell)
    page.insert_text((60, 200), '2. Print the shop with the highest total.')


def cells(page, _):
    # Words of neighboring cells stand as close as words of one sentence.
    page.insert_text((60, 60), '1. Fill in the table.')
    for y in (90, 110, 130):
        page.draw_line((60, y), (130, y))
    for x in (60, 92, 130):
        page.draw_line((x, 90), (x, 130))
    for y, words in ((104, ('Shop', 'Items')), (124, ('West', 'three'))):
        page.insert_text((64, y), words[0])
        page.insert_text((94, y), words[1])
    page.insert_text((60, 160), '2. Print the total.')


def hidden(page, _):
    page.insert_text((60, 60), '1. Count the vowels in a word.')
    page.insert_text((60, 90), 'Solution: WHITEKEY sum of matches', color=(1, 1, 1))
    page.insert_text((60, 120), 'Solution: GHOSTKEY loop over letters', render_mode=3)
    page.insert_text((60, 150), 'Solution: TINYKEY', fontsize=1)
    page.insert_text((60, 180), '2. Print the first letter of a word.')


def picture(text, size=(1000, 300)):
    image = Image.new('RGB', size, 'white')
    ImageDraw.Draw(image).text((40, 90), text, font=ImageFont.load_default(size=52), fill='black')
    data = io.BytesIO()
    image.save(data, 'PNG')
    return data.getvalue()


def layered(page, _):
    # A scanner that already recognized its page puts invisible words over the picture.
    page.insert_image(page.rect, stream=picture('1. Sum two integers', (1000, 1400)))
    page.insert_text((24, 90), '1. Sum two integers from the scanner', fontsize=24, render_mode=3)


def scan(page, number):
    if number == 2:
        page.insert_image(page.rect, stream=picture('2. Sum two integers', (1000, 1400)))
    else:
        page.insert_text((60, 90), '1. Read a word and print it twice.' if number == 1 else 'and print the result.\n3. Read n and print its square.')


def code(page, _):
    page.insert_text((60, 60), '1. What does this program print? Explain each step in one sentence.')
    for i, (indent, line) in enumerate([(0, 'def total(values):'), (4, 'result = 0'), (4, 'for value in values:'), (8, 'result += value'), (4, 'return result')]):
        # Real documents position each line instead of storing leading spaces.
        page.insert_text((80 + indent * 6.6, 90 + i * 14), line, fontname='cour', fontsize=11)
    page.insert_text((60, 190), '2. Change it to return the average.')


def key(page, _):
    page.insert_text((60, 60), '1. Read n and print n doubled.\n2. Read a name and greet it.')
    page.insert_text((60, 130), 'Answer Key', fontsize=14)
    page.insert_text((60, 160), '1. print(int(input()) * 2)\n2. print("Hello", input())')


def diagram(page, _):
    page.insert_text((60, 60), '1. Print the number of nodes in a list.')
    page.insert_text((60, 120), '2. Traverse the tree below in order.')
    page.insert_image(pymupdf.Rect(60, 150, 260, 230), stream=picture('A-B', (200, 80)))


pdf('exam.pdf', exam, 2)
pdf('columns.pdf', columns)
pdf('table.pdf', table)
pdf('cells.pdf', cells)
pdf('hidden.pdf', hidden)
pdf('layered.pdf', layered)
pdf('scan.pdf', scan, 3)
pdf('code.pdf', code)
pdf('key.pdf', key)
pdf('diagram.pdf', diagram)
pdf('long.pdf', lambda page, n: page.insert_text((60, 60), f'{n}. Print {n}.'), 13)
pdf('many.pdf', lambda page, n: page.insert_text((60, 60), '\n'.join(f'{(n - 1) * 40 + i}. Print {i}.' for i in range(1, 41))), 2)
pdf('locked.pdf', exam, 1, encryption=pymupdf.PDF_ENCRYPT_AES_256, user_pw='x', owner_pw='y')
files['picture.png'] = picture('Sum two integers')
files['code.png'] = picture('def total(values):\n    result = 0\n    for value in values:\n        result += value\n    return result', (1100, 560))
sideways = Image.open(io.BytesIO(picture('Sum two integers', (1000, 1000)))).rotate(90)
turned = Image.Exif()
turned[274] = 6  # the camera was held sideways
data = io.BytesIO()
sideways.save(data, 'JPEG', exif=turned)
files['sideways.jpg'] = data.getvalue()

doc = Document()
doc.add_paragraph('Loops homework')
doc.add_paragraph('Count the vowels in a word.', style='List Number')
spoken = doc.add_paragraph('You must read the word from the input. ')
secret = spoken.add_run('VANISHKEY use a set')
secret.font.hidden = True
white = spoken.add_run('WHITEKEY')
white.font.color.rgb = RGBColor(255, 255, 255)
doc.add_paragraph('Print a table like this one.', style='List Number')
grid = doc.add_table(rows=2, cols=2)
for i, value in enumerate(['n', 'square', '2', '4']):
    grid.cell(i // 2, i % 2).text = value
doc.add_page_break()
last = doc.add_paragraph('Draw the list shown here.', style='List Number')
last.add_run().add_picture(io.BytesIO(files['picture.png']), width=Inches(1))
gone = OxmlElement('w:del')
run = OxmlElement('w:r')
removed = OxmlElement('w:delText')
removed.text = 'DELETEDKEY'
run.append(removed)
gone.append(run)
last._p.append(gone)
data = io.BytesIO()
doc.save(data)
files['word.docx'] = data.getvalue()

deck = Presentation()
slide = deck.slides.add_slide(deck.slide_layouts[1])
slide.shapes.title.text = 'Question 1'
slide.placeholders[1].text = 'Read two numbers.\nPrint the larger one.'
slide.notes_slide.notes_text_frame.text = 'NOTESKEY use max'
slide = deck.slides.add_slide(deck.slide_layouts[5])
slide.shapes.title.text = 'Question 2'
cells = slide.shapes.add_table(2, 2, Inches(1), Inches(2), Inches(4), Inches(1)).table
for i, value in enumerate(['day', 'sales', 'Mon', '7']):
    cells.cell(i // 2, i % 2).text = value
slide = deck.slides.add_slide(deck.slide_layouts[1])
slide.shapes.title.text = 'HIDDENSLIDE answers'
slide._element.set('show', '0')
data = io.BytesIO()
deck.save(data)
files['slides.pptx'] = data.getvalue()


def archive(name, entries):
    out = io.BytesIO()
    with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as target:
        for entry, body in entries:
            target.writestr(entry, body)
    files[name] = out.getvalue()


doc = Document()
grid = doc.add_table(rows=3, cols=2)
for i, value in enumerate(['shop', 'day', 'North', 'Mon', '', 'Tue']):
    grid.cell(i // 2, i % 2).text = value
grid.cell(1, 0).merge(grid.cell(2, 0))
doc.add_paragraph('Pick one.', style='List Bullet')
data = io.BytesIO()
doc.save(data)
files['merged.docx'] = data.getvalue()

archive('entities.docx', [
    ('[Content_Types].xml', '<Types/>'),
    ('_rels/.rels', '<Relationships><Relationship Id="r1" Type="x/officeDocument" Target="word/document.xml"/></Relationships>'),
    ('word/document.xml', '<!DOCTYPE d [<!ENTITY a "aaaa">]><document><body><p><r><t>&a;</t></r></p></body></document>'),
])
archive('macro.docx', [('[Content_Types].xml', '<Types/>'), ('word/vbaProject.bin', 'x')])
archive('bomb.docx', [('[Content_Types].xml', '<Types/>'), ('word/document.xml', b'\0' * (33 * 1024 ** 2))])
print(json.dumps({name: base64.b64encode(body).decode('ascii') for name, body in files.items()}))
