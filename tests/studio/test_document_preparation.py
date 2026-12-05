from io import BytesIO
import pytest
from pypdf import PdfWriter
from pypdf.generic import NameObject,DictionaryObject,DecodedStreamObject
from graphen_studio.documents import DocumentService,chunk_page,MAX_UPLOAD_BYTES
from graphen_studio.storage import StudioStore
from graphen_studio.models import StudioError


def service(tmp_path):return DocumentService(StudioStore(tmp_path))


def pdf(pages,encrypted=False):
    writer=PdfWriter()
    for text in pages:
        page=writer.add_blank_page(width=300,height=300)
        if text:
            font=DictionaryObject({NameObject('/Type'):NameObject('/Font'),NameObject('/Subtype'):NameObject('/Type1'),NameObject('/BaseFont'):NameObject('/Helvetica')})
            page[NameObject('/Resources')]=DictionaryObject({NameObject('/Font'):DictionaryObject({NameObject('/F1'):writer._add_object(font)})})
            stream=DecodedStreamObject();stream.set_data(('BT /F1 12 Tf 20 250 Td ('+text+') Tj ET').encode())
            page[NameObject('/Contents')]=writer._add_object(stream)
    if encrypted:writer.encrypt('secret')
    output=BytesIO();writer.write(output);return output.getvalue()


def test_normalization_and_reprepare_same_upload_same_manifest(tmp_path):
    s=service(tmp_path);u=s.upload(BytesIO(b'\xef\xbb\xbfCafe\xcc\x81\r\nsecond\rthird'),'policy.md')
    a=s.prepare(u.id);b=s.prepare(u.id)
    assert a==b
    chunk=s.list_chunks(a.manifest_id)[0]
    assert chunk.text=='Café\nsecond\nthird' and chunk.source_start==0 and chunk.source_end==len(chunk.text)


@pytest.mark.parametrize('size,overlap',[(200,199),(200,0),(1200,150),(4000,500)])
def test_chunk_offsets_cover_normalized_page_and_always_advance(size,overlap):
    text='αβ policy\n\n'+'x'*420+'\n\n'+' y '*200
    chunks=chunk_page(text,chunk_size=size,overlap=overlap,page_number=3)
    assert chunks[0].source_start==0 and chunks[-1].source_end==len(text)
    for i,c in enumerate(chunks):
        assert c.text==text[c.source_start:c.source_end] and len(c.text)<=size and c.page_number==3
        if i:assert chunks[i-1].source_start<c.source_start<=chunks[i-1].source_end
    assert chunk_page(' \n\n ',chunk_size=size,overlap=overlap,page_number=None)==[]


def test_equal_bytes_distinct_uploads_keep_their_originals(tmp_path):
    s=service(tmp_path)
    first=s.upload(BytesIO(b'Same policy'),'first.txt');second=s.upload(BytesIO(b'Same policy'),'second.txt')
    a,b=s.prepare(first.id),s.prepare(second.id)
    assert a.manifest_id!=b.manifest_id
    assert s.get_manifest(a.manifest_id).upload_id==first.id
    assert s.store.record('uploads',second.id)['original_name']=='second.txt'
    assert 'locations' not in s.source(a.manifest_id)
    assert s.source(a.manifest_id)['prepared_manifest_id']==a.manifest_id


def test_pdf_page_boundaries_empty_warning_and_encryption(tmp_path):
    s=service(tmp_path)
    u=s.upload(BytesIO(pdf(['First',None,'Third'])),'policy.pdf');m=s.prepare(u.id)
    chunks=s.list_chunks(m.manifest_id)
    assert [c.page_number for c in chunks]==[1,3]
    assert m.warnings[0]['page_number']==2
    assert [c.input_index for c in chunks]==[0,1]
    for data in [pdf([None]),pdf(['Secret'],encrypted=True)]:
        u=s.upload(BytesIO(data),'bad.pdf')
        with pytest.raises(StudioError):s.prepare(u.id)


def test_exact_upload_and_content_budgets_no_partial_manifest(tmp_path):
    s=service(tmp_path)
    exact=s.upload(BytesIO(b'x'*MAX_UPLOAD_BYTES),'exact.txt');assert exact.size==MAX_UPLOAD_BYTES
    with pytest.raises(StudioError) as e:s.upload(BytesIO(b'x'*(MAX_UPLOAD_BYTES+1)),'over.txt')
    assert e.value.status==413
    with pytest.raises(StudioError) as e:s.prepare(exact.id)
    assert e.value.code=='TEXT_TOO_LARGE'
    u=s.upload(BytesIO(b'x'*5_000_001),'text.txt')
    with pytest.raises(StudioError):s.prepare(u.id)
    u=s.upload(BytesIO(pdf([None]*201)),'pages.pdf')
    with pytest.raises(StudioError) as e:s.prepare(u.id)
    assert e.value.code=='PDF_TOO_MANY_PAGES'
    u=s.upload(BytesIO(b'x'*1200),'chunks.txt')
    with pytest.raises(StudioError) as e:s.prepare(u.id,chunk_size=200,overlap=199)
    assert e.value.code=='TOO_MANY_CHUNKS'
    with s.store.connect() as db:assert db.execute('SELECT count(*) FROM prepared_manifests').fetchone()[0]==0
    assert not list(s.store.root.rglob('.tmp-*'))


@pytest.mark.parametrize('name,data',[('../escape.txt',b'ok'),('x\\evil.txt',b'ok'),('a.docx',b'ok'),('bad.txt',b'\xff'),('bad.pdf',b'not PDF')])
def test_original_path_and_format_rejected(tmp_path,name,data):
    with pytest.raises(StudioError):service(tmp_path).upload(BytesIO(data),name)


def test_exact_page_chunk_and_text_boundary_classification(tmp_path):
    s=service(tmp_path)
    u=s.upload(BytesIO(pdf(['Page']*200)),'exact-pages.pdf')
    assert s.prepare(u.id).chunk_count==200
    u=s.upload(BytesIO(b'x'*200_000),'exact-chunks.txt')
    assert s.prepare(u.id,chunk_size=200,overlap=0).chunk_count==1000
    u=s.upload(BytesIO(b'x'*5_000_000),'exact-text.txt')
    with pytest.raises(StudioError) as error:s.prepare(u.id,chunk_size=4000,overlap=0)
    # Text exactly at budget is allowed through text validation, but cannot fit the separate chunk budget.
    assert error.value.code=='TOO_MANY_CHUNKS'
