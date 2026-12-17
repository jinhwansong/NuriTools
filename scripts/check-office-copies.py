"""Optional developer integration check using python-docx, openpyxl and python-pptx."""
import json
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
from zipfile import ZipFile

from docx import Document
from openpyxl import Workbook, load_workbook
from pptx import Presentation

CLI = Path(__file__).resolve().parents[1] / "apps/meta-cleaner/dist-cli/cli.js"
AUTHOR = "Nuri Test Author"
CONTENT = "보고서 원문 보존 확인"


def check_copy(folder, suffix, source):
    original = folder / f"report.{suffix}"
    copy = folder / f"report.clean.{suffix}"
    source.save(original)
    before = original.read_bytes()
    proc = subprocess.run(
        ["node", CLI, "clean", "--input", original.name, "--output", copy.name, "--json", "--yes"],
        cwd=folder, capture_output=True, encoding="utf-8", timeout=30, check=False,
    )
    assert not proc.returncode, (proc.stdout, proc.stderr)
    report = json.loads(proc.stdout)["result"]
    assert not report["reportAfter"]["findings"]
    assert original.read_bytes() == before
    with ZipFile(original) as first, ZipFile(copy) as second:
        assert AUTHOR.encode() in first.read("docProps/core.xml")
        assert AUTHOR.encode() not in second.read("docProps/core.xml")
        assert set(first.namelist()) == set(second.namelist())
        for name in first.namelist():
            if name not in ("docProps/core.xml", "docProps/app.xml"):
                assert first.read(name) == second.read(name), name
    return copy


def main():
    with TemporaryDirectory(prefix="nuri-office-") as temp:
        folder = Path(temp)
        doc = Document()
        doc.core_properties.author = AUTHOR
        doc.add_paragraph(CONTENT)
        saved = Document(check_copy(folder, "docx", doc))
        assert saved.paragraphs[0].text == CONTENT
        print("DOCX paragraph and author checks passed")

        book = Workbook()
        book.properties.creator = AUTHOR
        book.active["A1"] = CONTENT
        book.active["B1"] = "=SUM(2,3)"
        sheet = load_workbook(check_copy(folder, "xlsx", book)).active
        assert sheet["A1"].value == CONTENT and sheet["B1"].value == "=SUM(2,3)"
        print("XLSX contents, formula and author checks passed")

        slides = Presentation()
        slides.core_properties.author = AUTHOR
        slides.slides.add_slide(slides.slide_layouts[0]).shapes.title.text = CONTENT
        saved_slides = Presentation(check_copy(folder, "pptx", slides))
        assert saved_slides.slides[0].shapes.title.text == CONTENT
        print("PPTX slide title and author checks passed")


if __name__ == "__main__":
    main()
