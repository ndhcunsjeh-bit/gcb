# -*- coding: utf-8 -*-
"""将规则整理 Markdown 转换为 Word 文档。"""
import re
from pathlib import Path
from docx import Document
from docx.shared import Pt, Cm, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml.ns import qn

BASE = Path(r"C:\比赛\工创杯\平台规则")
MD = BASE / "低碳运营平台规则整理.md"
OUT = BASE / "低碳运营平台规则整理.docx"

doc = Document()

# 页面边距
for sec in doc.sections:
    sec.top_margin = Cm(2.54)
    sec.bottom_margin = Cm(2.54)
    sec.left_margin = Cm(2.8)
    sec.right_margin = Cm(2.8)

# 默认正文样式
normal = doc.styles["Normal"]
normal.font.name = "Times New Roman"
normal.font.size = Pt(11)
normal._element.rPr.rFonts.set(qn("w:eastAsia"), "宋体")


def set_run_font(run, east_asia="宋体", size=11, bold=False, color=None):
    run.font.name = "Times New Roman"
    run._element.rPr.rFonts.set(qn("w:eastAsia"), east_asia)
    run.font.size = Pt(size)
    run.bold = bold
    if color:
        run.font.color.rgb = RGBColor(*color)


def add_runs(paragraph, text, size=11, east_asia="宋体", base_bold=False):
    """解析 **加粗** 片段并写入 run。"""
    parts = re.split(r"(\*\*.+?\*\*)", text)
    for part in parts:
        if not part:
            continue
        if part.startswith("**") and part.endswith("**"):
            run = paragraph.add_run(part[2:-2])
            set_run_font(run, east_asia, size, True)
        else:
            run = paragraph.add_run(part)
            set_run_font(run, east_asia, size, base_bold)


def add_heading(text, level):
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(10 if level > 1 else 14)
    p.paragraph_format.space_after = Pt(6)
    sizes = {1: 18, 2: 15, 3: 13, 4: 12}
    run = p.add_run(text)
    set_run_font(run, "黑体", sizes.get(level, 12), True)
    if level == 1:
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER


def add_body(text, indent=False, list_marker=None):
    p = doc.add_paragraph()
    p.paragraph_format.space_after = Pt(4)
    p.paragraph_format.line_spacing = 1.4
    if indent:
        p.paragraph_format.left_indent = Cm(0.74)
    if list_marker:
        run = p.add_run(list_marker)
        set_run_font(run, "宋体", 11, False)
    add_runs(p, text)


def add_table(rows):
    if len(rows) < 2:
        return
    header = rows[0]
    body = rows[1:]
    table = doc.add_table(rows=1, cols=len(header))
    table.style = "Table Grid"
    table.autofit = True
    hdr = table.rows[0].cells
    for i, cell_text in enumerate(header):
        hdr[i].text = ""
        p = hdr[i].paragraphs[0]
        add_runs(p, cell_text, size=10, base_bold=True)
    for row in body:
        cells = table.add_row().cells
        for i in range(len(header)):
            cells[i].text = ""
            p = cells[i].paragraphs[0]
            add_runs(p, row[i] if i < len(row) else "", size=10)
    doc.add_paragraph().paragraph_format.space_after = Pt(2)


def add_image(match):
    alt, path = match.group(1), match.group(2)
    img = BASE / path
    if img.exists():
        p = doc.add_paragraph()
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        run = p.add_run()
        run.add_picture(str(img), width=Cm(15.5))


lines = MD.read_text(encoding="utf-8").splitlines()
i = 0
while i < len(lines):
    line = lines[i].rstrip()

    # 表格块
    if line.strip().startswith("|"):
        rows = []
        while i < len(lines) and lines[i].strip().startswith("|"):
            cells = [c.strip() for c in lines[i].strip().strip("|").split("|")]
            if not re.match(r"^[\s:\-|]+$", lines[i].strip()):
                rows.append(cells)
            i += 1
        add_table(rows)
        continue

    # 图片
    m_img = re.match(r"!\[(.*?)\]\((.*?)\)", line.strip())
    if m_img:
        add_image(m_img)
        i += 1
        continue

    # 标题
    m_h = re.match(r"^(#{1,4})\s+(.*)$", line)
    if m_h:
        add_heading(m_h.group(2).strip(), len(m_h.group(1)))
        i += 1
        continue

    # 引用说明
    if line.strip().startswith(">"):
        p = doc.add_paragraph()
        p.paragraph_format.space_after = Pt(4)
        add_runs(p, line.strip().lstrip(">").strip(), size=10)
        i += 1
        continue

    # 列表
    m_ul = re.match(r"^[-]\s+(.*)$", line)
    m_ol = re.match(r"^(\d+)[.、]\s+(.*)$", line)
    if m_ul:
        add_body(m_ul.group(1), indent=True, list_marker="• ")
        i += 1
        continue
    if m_ol:
        add_body(m_ol.group(2), indent=True, list_marker=m_ol.group(1) + ". ")
        i += 1
        continue

    # 空行
    if not line.strip():
        i += 1
        continue

    # 普通段落
    add_body(line.strip())
    i += 1

doc.save(OUT)
print("saved:", OUT)
