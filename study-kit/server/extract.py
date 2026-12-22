"""Bounded document extraction. Input on stdin only. Never execute supplied code."""
import ast,base64,collections,io,json,os,re,shutil,subprocess,sys,zipfile
from pathlib import Path
MAX=12
def require(ok,msg):
    if not ok: raise ValueError(msg)

def preview(image):
    image.thumbnail((1050,1350))
    b=io.BytesIO()
    image.convert('RGB').save(b,format='JPEG',quality=68)
    return base64.b64encode(b.getvalue()).decode('ascii')

def ocr(image):
    exe=shutil.which('tesseract')
    if not exe:return '', 'Tesseract unavailable. Use a transcription or review the page visually.'
    b=io.BytesIO()
    image.save(b,format='PNG')
    p=subprocess.run([exe,'stdin','stdout','-l','eng'],input=b.getvalue(),capture_output=True,timeout=18)
    return p.stdout.decode('utf8','replace')[:18000], 'OCR transcription. Check symbols, indentation and numbering.'

def page(text,warning='',image=None):
    return {'text':text[:18000], 'warning':warning+(' Long page truncated.' if len(text)>18000 else ''),'image':preview(image) if image else ''}

def extract(raw,ext):
    require(0<len(raw)<=8*1024**2,'Each source must be 1 byte to 8 MiB.')
    if ext=='.pdf':
        import pymupdf as fitz
        from PIL import Image
        require(b'%PDF-' in raw[:1024],'Expected a PDF.')
        with fitz.open(stream=raw,filetype='pdf') as doc:
            require(not doc.needs_pass,'Unlock the PDF before uploading.')
            require(0<len(doc)<=MAX,'Choose a PDF of 1–12 pages.')
            pages=[]
            for p in doc:
                scale=min(2.8,2050/max(1,p.rect.width,p.rect.height))
                pic=p.get_pixmap(matrix=fitz.Matrix(scale,scale),colorspace=fitz.csRGB,alpha=False)
                image=Image.frombytes('RGB',(pic.width,pic.height),pic.samples)
                blocks=[b for b in p.get_text('blocks',sort=True) if b[6]==0 and b[4].strip()]
                w=p.rect.width
                left=[b for b in blocks if b[2]<=w*.52]
                right=[b for b in blocks if b[0]>=w*.48 and b not in left]
                flags=[]
                if len(left)>=2 and len(right)>=2 and min(b[1] for b in right)<max(b[3] for b in left):
                    across=[b for b in blocks if b not in left+right]
                    top=[b for b in across if b[1]<min(x[1] for x in left+right)]
                    blocks=top+left+right+[b for b in across if b not in top]
                    flags.append('Possible columns. Check reading order.')
                txt='\n'.join(b[4].rstrip() for b in blocks)
                if not txt.strip() or (len(txt.strip())<32 and p.get_images()):
                    guess,msg=ocr(image)
                    txt=guess.strip() or txt
                    flags.append(msg)
                elif p.get_images() or len(p.get_drawings())>3:
                    flags.append('Diagram or table possible. Compare with the original.')
                pages.append(page(txt,' '.join(flags),image))
            return pages
    if ext in ('.jpg','.jpeg','.png','.webp'):
        from PIL import Image,ImageOps
        with Image.open(io.BytesIO(raw)) as im:
            require(im.format in ['JPEG','PNG','WEBP'] and im.width*im.height<=12000000,'Use a supported image under 12 megapixels.')
            image=ImageOps.exif_transpose(im).convert('RGB')
            image.thumbnail((2100,2100))
            txt,msg=ocr(image)
            return [page(txt,msg,image)]
    if ext in ('.docx','.pptx'):
        with zipfile.ZipFile(io.BytesIO(raw)) as z:
            require(len(z.infolist())<1000 and sum(i.file_size for i in z.infolist())<32*1024**2,'Document too large after unpacking.')
            require(not any('vbaproject' in i.filename.lower() for i in z.infolist()),'Macros unsupported.')
        if ext=='.docx':
            from docx import Document
            doc=Document(io.BytesIO(raw))
            text=[]
            for e in doc.iter_inner_content():
                if hasattr(e,'text'):text.append(e.text)
                else:text.extend(' | '.join(cell.text for cell in row.cells) for row in e.rows)
            return [page('\n'.join(text),'Word text and tables only. Check diagrams in the original.')]
        from pptx import Presentation
        slides=Presentation(io.BytesIO(raw)).slides
        require(0<len(slides)<=MAX,'Choose 1–12 slides.')
        return [page('\n'.join(x.text for x in s.shapes if x.has_text_frame),'Check diagrams and speaker notes separately.') for s in slides]
    require(ext in ('.txt','.md','.py','.java','.c','.cc','.cpp','.h','.cs','.js','.ts','.json','.csv'), 'Unsupported file type.')
    txt=raw.decode('utf-8-sig')
    require('\0' not in txt and len(txt)<=18000,'Use up to 18,000 UTF-8 text characters.')
    return [page(txt)]

def split_pages(pages,code=False):
    edges=collections.Counter()
    for p in pages:
        lines=p['text'].strip().splitlines()
        edges.update(set(lines[:1]+lines[-1:]))
    out=[]; current=[]; start=1; seen=False; fence=False
    def finish(end):
        text='\n'.join(current).strip('\n')
        if text.strip():
            out.append({'original':text,'start':start,'end':max(start,end),
                  'flags':list(dict.fromkeys(p['warning'] for p in pages[start-1:max(start,end)] if p['warning']))})
    for i,p in enumerate(pages,1):
        lines=p['text'].splitlines()
        if not p['text'].strip():
            finish(i-1);current=[];start=i
            out.append({'original':'','start':i,'end':i,'flags':['Missing transcription. Review the page.']})
            start=i+1;seen=False
        for j,line in enumerate(lines):
            if not code and not fence and (re.fullmatch(r'\s*[-– ]*page\s+\d+(?:\s*(?:of|/)\s*\d+)?[-– ]*',line,re.I) or
               (len(pages)>1 and j in (0,len(lines)-1) and edges[line]>=2 and re.search(r'exam|review|course|university|copyright',line,re.I))):
                continue
            if line.lstrip().startswith('```'):fence=not fence
            if not code and not fence and re.match(r'^(?:#{1,4}\s*)?(?:(?:question|problem|exercise|q)\s*\d+\b|\d{1,3}[.)]\s+)',line,re.I):
                if seen:
                    finish(i if j and any(x.strip() for x in lines[:j]) else i-1)
                    current=[];start=i
                seen=True
            current.append(line.rstrip())
    finish(len(pages))
    return out

def repair(src):
    """Only suggest a missing Python block colon when the complete result parses."""
    if len(src)>12000:return None
    try: ast.parse(src);return None
    except SyntaxError as e:
        if 'expected' not in e.msg or ':' not in e.msg or not e.lineno:return None
        lines=src.split('\n');j=e.lineno-1
        if j>=len(lines) or not re.match(r'^\s*(?:def|if|elif|else|while|for|class|with|try|except|finally)\b',lines[j]):return None
        part,sep,comment=lines[j].partition('#')
        if part.rstrip().endswith(':'):return None
        lines[j]=part.rstrip()+':'+(' '+sep+comment if sep else '')
        fixed='\n'.join(lines)
        try:ast.parse(fixed)
        except SyntaxError:return None
        return fixed

def inspect(item,ext):
    src=item['original'];item['suggestion']=''
    item['restrictions']=[l for l in src.splitlines() if re.search(r'\b(must|only use|do not|don.t use|without|forbidden|may not)\b',l,re.I)][:12]
    if re.search(r'(?im)^\s*(solution|answer key|sample solution|answer)\s*[:\-]',src):item['flags'].append('Possible solution. Remove it before sharing.')
    if re.search(r'\b(debug|syntax error|fix the|correct the|find the error|identify the error|broken code)\b',src,re.I):
        item['flags'].append('Possible debugging exercise. The defect may be intentional.')
        return
    if ext not in ['.py','.md','.txt','.pdf','.docx','.pptx','.jpg','.jpeg','.png','.webp']:return
    parts=list(re.finditer(r'```(?:python|py)?\s*\n(.*?)\n```',src,re.S|re.I))
    old=parts[0][1] if len(parts)==1 else src
    if not parts and ext!='.py':
        # Restrict automatic proposals to a single, contiguous Python block.
        chunk=re.search(r'(?m)^(?:def|class|if|for|while) [^\n]+(?:\n(?:[ \t]+[^\n]+|(?=\n)))+',src)
        if chunk:old=chunk.group()
    proposal=repair(old)
    if proposal:
        item['suggestion']=src.replace(old,proposal,1)
        item['flags'].append('Suggested missing Python colon. The edited snippet parses. Check intent before accepting.')
    elif ext=='.py' or parts:
        try:ast.parse(old)
        except SyntaxError:item['flags'].append('Unresolved Python syntax. Review before sharing.')

if __name__=='__main__':
    try:
        if sys.platform.startswith('linux'):
            import resource
            resource.setrlimit(resource.RLIMIT_AS,(1024**3,1024**3))
            resource.setrlimit(resource.RLIMIT_CPU,(35,36))
        ext=Path(sys.argv[1]).suffix.lower()
        pages=extract(sys.stdin.buffer.read(8*1024**2+1),ext)
        items=split_pages(pages,ext in ('.py','.java','.js','.cpp','.c','.cs','.cc','.h','.ts'))
        require(0<len(items)<=60,'Choose a source with 1–60 questions.')
        for item in items:inspect(item,ext)
        print(json.dumps({'pages':pages,'items':items},ensure_ascii=True))
    except Exception as e:
        print(json.dumps({'error':str(e)[:180] if type(e)==ValueError else 'Could not safely read this file. Check its format or paste text.'}))
