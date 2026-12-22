import io,sys,unittest,shutil
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'server'))
from extract import extract,split_pages,inspect
from docx import Document
from pptx import Presentation
import pymupdf
from PIL import Image,ImageDraw,ImageFont

class Parsing(unittest.TestCase):
    def test_pdf(self):
        doc=pymupdf.open()
        for i,body in enumerate(['1. Read two integers.','Do not use sum().\n2. Print the largest.']):
            pg=doc.new_page()
            pg.insert_text((36,64),'COMP 163 Exam review\n'+body+'\nPage '+str(i+1)+' of 2')
        pages=extract(doc.tobytes(),'.pdf');items=split_pages(pages)
        self.assertEqual(len(items),2)
        self.assertTrue(pages[0]['image'])
        self.assertEqual(items[0]['end'],2)
        self.assertIn('Do not use',items[0]['original'])
        self.assertNotIn('Exam review',items[0]['original'])
        self.assertNotIn('Page 2',items[1]['original'])
    def test_word_and_slide(self):
        b=io.BytesIO();d=Document();d.add_paragraph('1. Count vowels');d.save(b)
        self.assertIn('vowels',extract(b.getvalue(),'.docx')[0]['text'])
        b=io.BytesIO();p=Presentation();s=p.slides.add_slide(p.slide_layouts[0]);s.shapes.title.text='Loops';p.save(b)
        self.assertIn('Loops',extract(b.getvalue(),'.pptx')[0]['text'])
    def test_ocr(self):
        img=Image.new('RGB',(950,160),'white')
        ImageDraw.Draw(img).text((25,45),'Sum two integers',font=ImageFont.load_default(size=56),fill='black')
        b=io.BytesIO();img.save(b,'PNG')
        x=extract(b.getvalue(),'.png')[0]
        self.assertTrue(x['image'])
        if shutil.which('tesseract'):self.assertIn('integers',x['text'].lower())
        else:self.assertIn('unavailable',x['warning'])
    def test_malformed(self):
        with self.assertRaises(ValueError):extract(b'bad','.pdf')
        with self.assertRaises(ValueError):extract(b'a'*18001,'.txt')
    def test_snippet(self):
        src='Write a function\n```python\ndef f(x)\n    return x\n```'
        d={'original':src,'flags':[]};inspect(d,'.md')
        self.assertIn('def f(x):',d['suggestion'])
        self.assertEqual(src,d['original'])
if __name__=='__main__':unittest.main()
