# 0단계 샘플 생성 스크립트. 이 폴더(samples) 안에만 파일을 만든다. 표준 라이브러리만 사용한다.
import os
import random
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))


def w(rel, data):
    path = os.path.join(HERE, rel)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'wb') as f:
        f.write(data)


def zip_bytes(entries):
    import io
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, 'w', zipfile.ZIP_DEFLATED) as z:
        for name, content in entries:
            z.writestr(name, content)
    return buf.getvalue()


KO = '안녕하세요. 통합 문서 편집기 시험 문장입니다.\n두 번째 줄: 가나다라마바사 ABC 123.\n세 번째 줄: 한글과 English 혼합.\n'

# TXT (0단계 합격 기준 3개 + 보조)
w('txt/en_ascii.txt', b'Hello world.\nSecond line.\nThird line 12345.\n')
w('txt/ko_utf8.txt', KO.encode('utf-8'))
w('txt/ko_long_utf8.txt', ''.join('%05d번째 줄: 긴 파일 시험용 한글 문장입니다.\n' % i for i in range(1, 5001)).encode('utf-8'))
w('txt/ko_cp949.txt', KO.encode('cp949'))
w('txt/ko_crlf_bom.txt', b'\xef\xbb\xbf' + KO.replace('\n', '\r\n').encode('utf-8'))
w('txt/empty.txt', b'')

# 확장자와 내용이 다른 파일 5개 (모두 열기 거절이 기대 결과)
w('mismatch/fake_pdf.txt', b'%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n')
w('mismatch/fake_xlsx.pdf', zip_bytes([('xl/workbook.xml', '<workbook/>'), ('[Content_Types].xml', '<Types/>')]))
w('mismatch/fake_pptx.xlsx', zip_bytes([('ppt/presentation.xml', '<p:presentation/>'), ('[Content_Types].xml', '<Types/>')]))
w('mismatch/fake_hwp.hwpx', bytes([0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1]) + bytes(504))
rnd = random.Random(20261209)
w('mismatch/binary_noise.txt', bytes(rnd.randrange(256) for _ in range(2048)) + b'\x00\x00\x00')

# 형식 판별 전용 최소 파일 (뷰어용 실제 문서가 아님, 시그니처와 zip 구조만 갖춤)
w('detect_ok/ok.pdf', b'%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n')
w('detect_ok/ok.xlsx', zip_bytes([('[Content_Types].xml', '<Types/>'), ('xl/workbook.xml', '<workbook/>')]))
w('detect_ok/ok.pptx', zip_bytes([('[Content_Types].xml', '<Types/>'), ('ppt/presentation.xml', '<p:presentation/>')]))
w('detect_ok/ok.hwpx', zip_bytes([('mimetype', 'application/hwp+zip'), ('Contents/header.xml', '<head/>'), ('Contents/section0.xml', '<sec/>')]))
w('detect_ok/ok.hwp', bytes([0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1]) + bytes(504))
print('samples ok')
