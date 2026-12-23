from io import BytesIO
from pathlib import Path
import json
import math
from xml.sax.saxutils import escape

from flask import Flask, jsonify, render_template, request, send_file
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, LongTable, TableStyle

app = Flask(__name__, static_folder="public", static_url_path="")
app.config["MAX_CONTENT_LENGTH"] = 256 * 1024
MODEL = json.loads(Path(__file__).with_name("model.json").read_text(encoding="utf-8"))


def number(value, low, high, label):
    try:
        n = float(value)
    except (ValueError, TypeError):
        raise ValueError(f"Enter a valid {label}.")
    if not math.isfinite(n) or not low <= n <= high:
        raise ValueError(f"{label} must be between {low:g} and {high:g}.")
    return n


def clean_text(value, label, required=True):
    text = str(value or "").strip()
    if (required and not text) or len(text) > 100:
        raise ValueError(f"Enter a valid {label} (up to 100 characters).")
    return text


def summarize(payload):
    scale = number(payload.get("scale", 10), 1, 100, "Grade scale")
    rows = payload.get("rows", [])
    if not isinstance(rows, list) or not 1 <= len(rows) <= 200:
        raise ValueError("Add between 1 and 200 subjects.")
    mode = payload.get("mode", "marks")
    if mode not in ("marks", "points"):
        raise ValueError("Choose a grading mode.")
    bands = []
    if mode == "marks":
        raw_bands = payload.get("bands", [])
        if not isinstance(raw_bands, list) or not 1 <= len(raw_bands) <= 30:
            raise ValueError("Enter valid grading rules.")
        for band in raw_bands:
            bands.append((number(band.get("min"), 0, 100, "Minimum percentage"),
                          number(band.get("points"), 0, scale, "Grade points")))
        if len({x[0] for x in bands}) != len(bands) or not any(x[0] == 0 for x in bands):
            raise ValueError("Grading rules need unique thresholds including 0%.")
        bands.sort(reverse=True)
    result = []
    terms = {}
    for row in rows:
        term = clean_text(row.get("semester"), "semester")
        subject = clean_text(row.get("subject"), "subject")
        maximum = number(row.get("max"), 0.01, 1000000, "Maximum marks")
        marks = number(row.get("marks"), 0, maximum, "Marks")
        credits = number(row.get("credits"), 0.01, 10000, "Credits")
        percent = marks / maximum * 100
        points = (next(p for threshold, p in bands if percent >= threshold)
                  if mode == "marks" else number(row.get("points"), 0, scale, "Grade points"))
        result.append(dict(semester=term, subject=subject, marks=marks, max=maximum,
                           credits=credits, percent=percent, points=points))
        group = terms.setdefault(term, dict(semester=term, marks=0, max=0, credits=0, weighted=0))
        group["marks"] += marks
        group["max"] += maximum
        group["credits"] += credits
        group["weighted"] += points * credits
    credits = sum(r["credits"] for r in result)
    marks = sum(r["marks"] for r in result)
    maximum = sum(r["max"] for r in result)
    for term in terms.values():
        term["sgpa"] = term["weighted"] / term["credits"]
    return dict(rows=result, semesters=list(terms.values()), scale=scale, credits=credits,
                marks=marks, max=maximum, percent=marks / maximum * 100,
                cgpa=sum(r["points"] * r["credits"] for r in result) / credits)


@app.get("/")
def home():
    return render_template("index.html")


@app.post("/api/predict")
def predict():
    try:
        data = request.get_json(silent=True) or {}
        study = number(data.get("studytime"), 1, 4, "Study category")
        if study != int(study):
            raise ValueError("Choose a whole study category.")
        values = dict(studytime=study, G1=number(data.get("g1"), 0, 20, "Winter grade"),
                      G2=number(data.get("g2"), 0, 20, "Summer grade"))
        raw = MODEL["intercept"] + sum(c * values[f] for f, c in
                                      zip(MODEL["features"], MODEL["coefficients"]))
        return jsonify(grade=round(max(0, min(20, raw)), 2), capped=not 0 <= raw <= 20)
    except (ValueError, TypeError, AttributeError) as exc:
        return jsonify(error=str(exc)), 400


@app.post("/api/calculate")
def calculate():
    try:
        return jsonify(summarize(request.get_json(silent=True) or {}))
    except (ValueError, TypeError, AttributeError) as exc:
        return jsonify(error=str(exc)), 400


@app.post("/api/marksheet")
def marksheet():
    try:
        payload = request.get_json(silent=True) or {}
        name = clean_text(payload.get("name"), "student name")
        college = clean_text(payload.get("college"), "college", False)
        roll = clean_text(payload.get("roll"), "roll number", False)
        data = summarize(payload)
        buffer = BytesIO()
        doc = SimpleDocTemplate(buffer, pagesize=A4, leftMargin=38, rightMargin=38,
                                topMargin=40, bottomMargin=40, title="Student Marksheet")
        styles = getSampleStyleSheet()
        styles.add(ParagraphStyle("SmallCell", parent=styles["Normal"], fontSize=9, leading=12))
        def p(value, style="Normal"):
            return Paragraph(escape(str(value)), styles[style])
        story = [p("Student Marksheet", "Title"), Spacer(1, 12), p(f"Student: {name}")]
        if college:
            story.append(p(f"College: {college}"))
        if roll:
            story.append(p(f"Roll number: {roll}"))
        story += [Spacer(1, 14), p(f"Total marks: {data['marks']:g} / {data['max']:g}"),
                  p(f"Percentage: {data['percent']:.2f}%"),
                  p(f"CGPA: {data['cgpa']:.2f} / {data['scale']:g}")]
        for term in data["semesters"]:
            story += [Spacer(1, 16), p(term["semester"], "Heading2")]
            table_rows = [[p(x, "SmallCell") for x in ["Subject", "Marks", "Max", "Credits", "Points"]]]
            for row in data["rows"]:
                if row["semester"] == term["semester"]:
                    table_rows.append([p(row["subject"], "SmallCell"),
                                       *[p(f"{row[k]:g}", "SmallCell") for k in ("marks", "max", "credits", "points")]])
            table = LongTable(table_rows, colWidths=[205, 75, 65, 70, 85], repeatRows=1)
            table.setStyle(TableStyle([
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#a8e5c8")),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#edf5f1")]),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 7),
                ("TOPPADDING", (0, 0), (-1, -1), 7),
            ]))
            story += [table, Spacer(1, 6), p(f"SGPA: {term['sgpa']:.2f} / {data['scale']:g}")]
        story += [Spacer(1, 20), p("Unofficial academic summary.", "SmallCell")]
        doc.build(story)
        buffer.seek(0)
        return send_file(buffer, mimetype="application/pdf", as_attachment=True,
                         download_name="student-marksheet.pdf")
    except (ValueError, TypeError, AttributeError) as exc:
        return jsonify(error=str(exc)), 400


if __name__ == "__main__":
    app.run(port=5000, debug=False)
