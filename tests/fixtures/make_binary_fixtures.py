"""Generate the non-UTF-8 fixtures used by the browser tests.

Run from this directory:  python make_binary_fixtures.py
No real financial data is included.
"""

from pathlib import Path

HERE = Path(__file__).resolve().parent

valid_tax = (
    "عنوان ردیف اظهارنامه,شماره مالیاتی صورتحساب,مقدار موثر در اظهارنامه\n"
    "فروش خالص کالاها و خدمات موضوع ماده (۷) (نقدی و نسیه),A12Y9R0506000001149690,361534200\n"
    "فروش خالص کالاها و خدمات موضوع ماده (۷) (نقدی و نسیه),A12Y9R0506000001191521,235228835\n"
)

# UTF-16 LE with BOM (the format of the real accounting export).
(HERE / "valid-utf16le.csv").write_bytes(b"\xff\xfe" + valid_tax.encode("utf-16-le"))

# UTF-8 with BOM.
(HERE / "valid-utf8-bom.csv").write_bytes(b"\xef\xbb\xbf" + valid_tax.encode("utf-8"))

# Windows-1256 Arabic-script text (the encoding cannot represent Persian yeh).
cp1256_text = (
    "عنوان ردي,شماره مالي,مقدار\n"
    "فروش خالص,ABC123,1000\n"
    "فروش خالص,ABC124,2000\n"
)
(HERE / "valid-cp1256.csv").write_bytes(cp1256_text.encode("cp1256"))

# Truly empty file.
(HERE / "empty.csv").write_bytes(b"")

# Binary content with a .csv name (a small PDF-like header).
pdf_like = (
    b"%PDF-1.7\n%\xe2\xe3\xcf\xd3\n1 0 obj\n<< /Type /Catalog >>\n"
    b"stream\n\x00\x01\x02\x03\x04\x05\xff\xfe\x00\x00binary\nendstream\n"
)
(HERE / "fake-binary.csv").write_bytes(pdf_like)

# A ZIP-like signature with a .csv name (simulates an xlsx renamed to csv).
(HERE / "fake-zip.csv").write_bytes(b"PK\x03\x04\x14\x00\x00\x00\x08\x00" + bytes(range(256)) * 4)

# A real .xlsx extension for the format-rejection test.
(HERE / "sample.xlsx").write_bytes(b"PK\x03\x04\x14\x00\x00\x00\x08\x00fake-xlsx")
