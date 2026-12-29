"""Reading and writing documents. Bytes in, text out, and the other way round. No I/O."""

from __future__ import annotations

import csv
import io
import re
import zipfile
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from pathlib import PurePosixPath
from typing import Any, Literal

from docx import Document
from docx.document import Document as DocumentType
from docx.table import Table
from docx.text.paragraph import Paragraph
from openpyxl import Workbook, load_workbook
from openpyxl.styles import Font
from openpyxl.utils import get_column_letter
from pypdf import PdfReader
from pypdf.errors import PyPdfError

from .search import readable

Kind = Literal["pdf", "document", "spreadsheet", "text", "image", "audio"]
Format = Literal["docx", "xlsx", "md", "csv", "txt"]

MAX_CHARS = 400_000
MAX_UNPACKED = 80_000_000  # a small zip can hide a very large file
MAX_PAGES = 400
MAX_ROWS = 20_000
CHUNK = 1_400

WORD = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
SHEET = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
MIMES: dict[Format, str] = {
    "docx": WORD,
    "xlsx": SHEET,
    "md": "text/markdown",
    "csv": "text/csv",
    "txt": "text/plain",
}
AUDIO = {
    **{".mp3": "audio/mpeg", ".wav": "audio/wav", ".m4a": "audio/mp4", ".ogg": "audio/ogg"},
    **{".webm": "audio/webm", ".aac": "audio/aac", ".flac": "audio/flac"},
}
TEXT = {
    *(".txt", ".md", ".markdown", ".csv", ".tsv", ".json", ".yaml", ".yml", ".toml", ".xml"),
    *(".html", ".htm", ".css", ".scss", ".js", ".jsx", ".ts", ".tsx", ".mjs", ".py", ".java"),
    *(".kt", ".kts", ".c", ".h", ".cpp", ".hpp", ".cs", ".go", ".rs", ".rb", ".php", ".swift"),
    *(".sql", ".sh", ".ps1", ".bat", ".log", ".ini", ".cfg", ".tex", ".bib", ".srt", ".vtt"),
    *(".ics", ".gradle", ".dockerfile", ".r", ".ipynb", ".diff", ".patch"),
}
SECRET_FILES = re.compile(r"^\.env(\..+)?$|\.(pem|key|p12|pfx|keystore|jks)$|^id_(rsa|ed25519)$")


class Unreadable(Exception):
    """The message is safe to show."""


@dataclass(frozen=True, slots=True)
class Passage:
    place: str  # 'page 3', 'sheet Costs', or nothing
    text: str


# ---------------------------------------------------------------- what it is
def sniff(name: str, data: bytes) -> tuple[Kind, str]:
    """From the bytes first and the name second. What the sender calls it doesn't count."""
    ending = PurePosixPath(name.lower()).suffix
    if SECRET_FILES.search(name.lower()):
        raise Unreadable("That looks like a file with keys in it, so I'd rather not have it.")
    if data.startswith(b"%PDF-"):
        return "pdf", "application/pdf"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image", "image/png"
    if data.startswith(b"\xff\xd8\xff"):
        return "image", "image/jpeg"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image", "image/webp"
    if data.startswith(b"PK\x03\x04"):
        if ending == ".docx":
            return "document", WORD
        if ending == ".xlsx":
            return "spreadsheet", SHEET
        raise Unreadable("I can read Word and Excel files, but not this kind of package.")
    if ending in AUDIO:
        return "audio", AUDIO[ending]
    if ending in TEXT or not ending or ending == ".env.example":
        if b"\x00" in data[:4096] and not data.startswith((b"\xff\xfe", b"\xfe\xff")):
            raise Unreadable("That isn't a text file, whatever its name says.")
        return "text", "text/csv" if ending == ".csv" else "text/plain"
    raise Unreadable(
        "I can't read that kind of file yet. PDF, Word, Excel, images, audio and text work."
    )


# ---------------------------------------------------------------- reading
def read(kind: Kind, name: str, data: bytes) -> list[Passage]:
    """Empty when there are no words in it to find: a photo, a recording, a scan."""
    try:
        match kind:
            case "pdf":
                return _capped(_pdf(data))
            case "document":
                _bomb(data)
                return _capped(_docx(data))
            case "spreadsheet":
                _bomb(data)
                return _capped(_xlsx(data))
            case "text":
                return _capped(_text(name, data))
    except Unreadable:
        raise
    except (PyPdfError, zipfile.BadZipFile, KeyError, ValueError, OSError, RecursionError) as exc:
        raise Unreadable("That file seems to be damaged.") from exc
    except Exception as exc:  # three parsers, each with their own surprises for a broken file
        raise Unreadable("I couldn't make sense of that file.") from exc
    return []


def _bomb(data: bytes) -> None:
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        if sum(i.file_size for i in z.infolist()) > MAX_UNPACKED:
            raise Unreadable("That file is far larger inside than it looks, so I left it closed.")


def _capped(passages: Iterable[Passage]) -> list[Passage]:
    out, left = [], MAX_CHARS
    for p in passages:
        text = p.text.replace("\x00", "").strip()
        if not text:
            continue
        out.append(Passage(p.place, text[:left]))
        left -= len(text)
        if left <= 0:
            break
    return out


def _pdf(data: bytes) -> Iterable[Passage]:
    reader = PdfReader(io.BytesIO(data))
    if reader.is_encrypted and not reader.decrypt(""):
        raise Unreadable("That PDF is locked with a password.")
    for i, page in enumerate(reader.pages[:MAX_PAGES], 1):
        yield Passage(f"page {i}", page.extract_text() or "")


def _docx(data: bytes) -> Iterable[Passage]:
    doc: DocumentType = Document(io.BytesIO(data))
    lines: list[str] = []
    for item in doc.iter_inner_content():
        if isinstance(item, Paragraph):
            style = str(item.style.name if item.style else "")
            level = re.match(r"Heading (\d)", style)
            mark = "#" * int(level[1]) + " " if level else "- " if "List" in style else ""
            if item.text.strip():
                lines.append(mark + item.text.strip())
        elif isinstance(item, Table):
            lines += [" | ".join(c.text.strip() for c in row.cells) for row in item.rows]
    yield Passage("", "\n".join(lines))


def _xlsx(data: bytes) -> Iterable[Passage]:
    book = load_workbook(io.BytesIO(data), read_only=True, data_only=True)
    try:
        for sheet in book.worksheets:
            rows = []
            for i, row in enumerate(sheet.iter_rows(values_only=True)):
                if i >= MAX_ROWS:
                    break
                cells = ["" if v is None else str(v) for v in row]
                if any(cells):
                    rows.append(" | ".join(cells).rstrip(" |"))
            yield Passage(f"sheet {sheet.title}", "\n".join(rows))
    finally:
        book.close()


def _text(name: str, data: bytes) -> Iterable[Passage]:
    for encoding in ("utf-8-sig", "utf-16" if data[:2] in (b"\xff\xfe", b"\xfe\xff") else "utf-8"):
        try:
            text = data.decode(encoding)
            break
        except UnicodeDecodeError:
            continue
    else:
        text = data.decode("cp1252", "replace")
    if name.lower().endswith((".html", ".htm")):
        text = readable(text)[1]
    yield Passage("", text)


def chunks(passages: Sequence[Passage]) -> list[Passage]:
    """Pieces small enough to compare, cut where a paragraph or a sentence ends if possible."""
    out: list[Passage] = []
    for p in passages:
        rest = p.text
        while rest:
            if len(rest) <= CHUNK:
                out.append(Passage(p.place, rest))
                break
            cut = max(rest.rfind("\n", CHUNK // 2, CHUNK), rest.rfind(". ", CHUNK // 2, CHUNK) + 1)
            cut = cut if cut > 0 else CHUNK
            out.append(Passage(p.place, rest[:cut].strip()))
            rest = rest[cut:].strip()
    return out


# ---------------------------------------------------------------- writing
HEADING = re.compile(r"^(#{1,6})\s+(.*)$")
BULLET = re.compile(r"^\s*[-*•]\s+(.*)$")
NUMBERED = re.compile(r"^\s*\d+[.)]\s+(.*)$")
RULE = re.compile(r"^\s*\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)*\|?\s*$")
STRONG = re.compile(r"\*\*(.+?)\*\*")
NUMBER = re.compile(r"^-?\d{1,15}(?:\.\d+)?$")
RISKY = ("=", "+", "-", "@", "\t", "\r")


def write(form: Format, title: str, content: str) -> bytes:
    """`content` is Markdown. For a spreadsheet, its tables, or lines of comma separated values."""
    match form:
        case "docx":
            return _write_docx(title, content)
        case "xlsx":
            return _write_xlsx(title, content)
        case "csv":
            return _write_csv(content)
        case _:
            return content.strip().encode() + b"\n"


def _cells(line: str) -> list[str]:
    return [c.strip().replace("\\|", "|") for c in re.split(r"(?<!\\)\|", line.strip().strip("|"))]


def tables(content: str) -> list[tuple[str, list[list[str]]]]:
    """Every Markdown table with the heading above it. Without one, the lines read as CSV."""
    out: list[tuple[str, list[list[str]]]] = []
    heading = ""
    rows: list[list[str]] = []
    for line in [*content.splitlines(), ""]:
        if line.strip().startswith("|") or (rows and "|" in line):
            if not RULE.match(line):
                rows.append(_cells(line))
            continue
        if rows:
            out.append((heading, rows))
            rows = []
        found = HEADING.match(line)
        if found:
            heading = found[2].strip()
    if out:
        return out
    lines = [x for x in content.splitlines() if x.strip() and not HEADING.match(x)]
    return [("", [[c.strip() for c in row] for row in csv.reader(lines)])] if lines else []


def _write_docx(title: str, content: str) -> bytes:
    doc = Document()
    lines = content.strip().splitlines()
    first = HEADING.match(lines[0]) if lines else None
    if first is None or first[2].strip().lower() != title.strip().lower():
        doc.add_heading(title, 0)
    i = 0
    while i < len(lines):
        line = lines[i]
        if line.strip().startswith("|"):
            rows = []
            while i < len(lines) and lines[i].strip().startswith("|"):
                if not RULE.match(lines[i]):
                    rows.append(_cells(lines[i]))
                i += 1
            _docx_table(doc, rows)
            continue
        if found := HEADING.match(line):
            doc.add_heading(found[2].strip(), min(len(found[1]), 4))
        elif found := BULLET.match(line):
            _rich(doc.add_paragraph(style="List Bullet"), found[1])
        elif found := NUMBERED.match(line):
            _rich(doc.add_paragraph(style="List Number"), found[1])
        elif line.strip() and not re.fullmatch(r"\s*[-*_]{3,}\s*", line):
            _rich(doc.add_paragraph(), line.strip())
        i += 1
    out = io.BytesIO()
    doc.save(out)
    return out.getvalue()


def _rich(paragraph: Paragraph, text: str) -> None:
    for i, part in enumerate(STRONG.split(text)):
        if part:
            paragraph.add_run(part).bold = bool(i % 2)


def _docx_table(doc: DocumentType, rows: list[list[str]]) -> None:
    if not rows:
        return
    width = max(map(len, rows))
    table = doc.add_table(rows=0, cols=width, style="Light Grid Accent 1")
    for row in rows:
        for cell, text in zip(table.add_row().cells, row, strict=False):
            _rich(cell.paragraphs[0], text)


def _write_xlsx(title: str, content: str) -> bytes:
    book = Workbook()
    book.remove(book.active)  # type: ignore[arg-type]
    used: set[str] = set()
    for n, (heading, rows) in enumerate(tables(content) or [("", [[content.strip()]])], 1):
        name = re.sub(r"[\[\]:*?/\\']", " ", heading or (title if n == 1 else "")).strip()[:28]
        name = name or f"Sheet {n}"
        name = name if name.lower() not in used else f"{name[:24]} {n}"
        used.add(name.lower())
        sheet = book.create_sheet(name)
        widths: dict[int, int] = {}
        for r, row in enumerate(rows[:MAX_ROWS], 1):
            for c, raw in enumerate(row, 1):
                text = STRONG.sub(r"\1", raw)
                cell = sheet.cell(r, c)
                value: Any = text
                if r > 1 and NUMBER.match(text) and not re.match(r"^-?0\d", text):
                    value = float(text) if "." in text else int(text)
                cell.value = value
                if isinstance(value, str):
                    cell.data_type = "s"  # words from a web page never become a formula
                if r == 1:
                    cell.font = Font(bold=True)
                widths[c] = max(widths.get(c, 8), min(60, len(text) + 2))
        for c, width in widths.items():
            sheet.column_dimensions[get_column_letter(c)].width = width
        sheet.freeze_panes = "A2"
    out = io.BytesIO()
    book.save(out)
    return out.getvalue()


def _write_csv(content: str) -> bytes:
    out = io.StringIO()
    writer = csv.writer(out)
    for _, rows in tables(content)[:1]:
        for row in rows:
            writer.writerow([_harmless(STRONG.sub(r"\1", c)) for c in row])
    return ("\ufeff" + out.getvalue()).encode()


def _harmless(cell: str) -> str:
    """A spreadsheet runs a cell that starts with one of these."""
    return f"'{cell}" if cell.startswith(RISKY) and not NUMBER.match(cell) else cell
