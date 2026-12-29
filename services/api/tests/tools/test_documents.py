"""Documents in and out, with the kinds of files people really have."""

from __future__ import annotations

import io
import zipfile

import pytest
from openpyxl import load_workbook

from app.tools import documents as d
from app.tools.documents import Unreadable

REPORT = """# Q3 report

The **main** point.

- one
- two

| Name | Cost |
|---|---|
| Hosting | 12.5 |
| Trick | =1+1 |

1. first
"""


def test_a_word_file_comes_back_as_written() -> None:
    data = d.write("docx", "Q3 report", REPORT)
    assert d.sniff("Q3 report.docx", data)[0] == "document"
    text = d.read("document", "Q3 report.docx", data)[0].text
    assert text.count("Q3 report") == 1
    assert "The main point." in text and "- one" in text and "Hosting | 12.5" in text


def test_a_spreadsheet_has_numbers_and_never_a_formula_from_words() -> None:
    data = d.write("xlsx", "Costs", REPORT)
    sheet = load_workbook(io.BytesIO(data)).worksheets[0]
    assert sheet.title == "Q3 report"
    assert sheet["B2"].value == 12.5
    assert sheet["B3"].data_type == "s"
    read = d.read("spreadsheet", "Costs.xlsx", data)[0]
    assert read.place == "sheet Q3 report" and "Hosting | 12.5" in read.text


def test_csv_text_is_fine_for_a_spreadsheet_too() -> None:
    sheet = load_workbook(io.BytesIO(d.write("xlsx", "x", "a,b\n1,2"))).worksheets[0]
    assert [c.value for c in sheet[2]] == [1, 2]
    assert b"'=1+1" in d.write("csv", "x", REPORT)


def test_what_it_is_comes_from_the_bytes() -> None:
    assert d.sniff("photo.txt", b"\x89PNG\r\n\x1a\n....") == ("image", "image/png")
    for name, data in {
        "program.exe": b"MZ\x00\x00",
        "notes.txt": b"MZ\x00\x01\x00",
        "archive.zip": b"PK\x03\x04",
        ".env": b"KEY=1",
        "server.pem": b"-----BEGIN",
    }.items():
        with pytest.raises(Unreadable):
            d.sniff(name, data)


def test_a_broken_or_exploding_file_is_refused() -> None:
    with pytest.raises(Unreadable):
        d.read("pdf", "x.pdf", b"%PDF-1.7 nothing here")
    with pytest.raises(Unreadable):
        d.read("document", "x.docx", b"PK\x03\x04 not a zip")
    bomb = io.BytesIO()
    with zipfile.ZipFile(bomb, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("word/document.xml", b"0" * (d.MAX_UNPACKED + 1))
    with pytest.raises(Unreadable, match="larger inside"):
        d.read("document", "x.docx", bomb.getvalue())


def test_nothing_gets_lost_between_the_pieces() -> None:
    text = "\n".join(f"Line {i} says something about topic {i * 7}." for i in range(400))
    pieces = d.chunks([d.Passage("page 1", text)])
    assert all(len(p.text) <= d.CHUNK for p in pieces)
    assert "".join("".join(p.text.split()) for p in pieces) == "".join(text.split())


def test_bangla_and_odd_encodings() -> None:
    assert d.read("text", "a.txt", "কাল সকালে".encode())[0].text == "কাল সকালে"
    assert d.read("text", "a.txt", "naïve".encode("cp1252"))[0].text == "naïve"
