const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const el = (tag, text) => {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
};
async function post(url, payload) {
  const response = await fetch(url, {
    method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(payload)
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.error || "Unable to complete the request.");
  }
  return response;
}
$$(".tabs button").forEach(button => button.addEventListener("click", () => {
  $$(".tabs button").forEach(b => b.classList.toggle("active", b === button));
  $$(".panel").forEach(panel => panel.hidden = panel.id !== button.dataset.tab);
}));
$("#prediction").addEventListener("submit", async event => {
  event.preventDefault();
  const values = Object.fromEntries(new FormData(event.target));
  try {
    const data = await (await post("/api/predict", values)).json();
    $("#prediction-title").textContent = "Estimated final grade";
    $("#prediction-score").replaceChildren(document.createTextNode(data.grade.toFixed(2) + " "), el("small", "/ 20"));
    $("#progress").style.width = data.grade * 5 + "%";
    $("#prediction-note").textContent = data.capped
      ? "The estimate was limited to the 0–20 scale." : "Actual grades can differ from this estimate.";
  } catch (error) {
    $("#prediction-note").textContent = error.message;
  }
});
function inputCell(row, key, value, type = "text", min, max) {
  const cell = el("td"), input = el("input");
  input.type = type;
  input.value = value ?? "";
  input.dataset.key = key;
  input.setAttribute("aria-label", key);
  if (type === "number") {
    input.step = "any";
    if (min !== undefined) input.min = min;
    if (max !== undefined) input.max = max;
  } else input.maxLength = 100;
  cell.append(input); row.append(cell);
}
function removeCell(row, onRemove) {
  const cell = el("td"), button = el("button", "Remove");
  button.type = "button"; button.className = "remove";
  button.addEventListener("click", () => { row.remove(); if (onRemove) onRemove(); });
  cell.append(button); row.append(cell);
}
function headers(head, labels) {
  const row = el("tr");
  labels.forEach(label => row.append(el("th", label)));
  head.replaceChildren(row);
}
function readRows(body) {
  return $$("tr", body).map(row => Object.fromEntries(
    $$("input[data-key]", row).map(input => [input.dataset.key, input.value])
  ));
}
function displayMetrics(container, items) {
  const metrics = el("div"); metrics.className = "metrics";
  items.forEach(([label, value]) => {
    const item = el("div"); item.className = "metric";
    item.append(el("span", label), el("b", value)); metrics.append(item);
  });
  container.replaceChildren(metrics);
}
function setupEditor(root, isSheet) {
  root.append($("#editor-template").content.cloneNode(true));
  const subjects = $(".subjects", root), bands = $(".bands", root);
  const summary = $(".summary", root), download = $(".download", root);
  const scale = $(".scale", root), mode = $(".mode", root);
  let lastPayload = null;
  const clear = () => { summary.replaceChildren(); summary.classList.remove("error"); download.hidden = true; lastPayload = null; };
  function addBand(min, points) {
    const row = el("tr");
    inputCell(row, "min", min, "number", 0, 100);
    inputCell(row, "points", points, "number", 0, Number(scale.value));
    removeCell(row, clear); bands.append(row);
  }
  function addSubject(data = {}) {
    const row = el("tr");
    if (isSheet) inputCell(row, "semester", data.semester ?? "Semester 1");
    inputCell(row, "subject", data.subject ?? "");
    inputCell(row, "marks", data.marks ?? "", "number", 0);
    inputCell(row, "max", data.max ?? 100, "number", 0.01);
    if (mode.value === "points") inputCell(row, "points", data.points ?? "", "number", 0, Number(scale.value));
    inputCell(row, "credits", data.credits ?? 3, "number", 0.01);
    removeCell(row, clear); subjects.append(row);
  }
  function renderSubjects(rows) {
    const labels = [...(isSheet ? ["Semester"] : []), "Subject",
      "Marks", "Out of", ...(mode.value === "points" ? ["Grade points"] : []), "Credits", ""];
    headers($(".subject-head", root), labels);
    subjects.replaceChildren();
    rows.forEach(addSubject);
  }
  function resetBands() {
    bands.replaceChildren();
    [90, 80, 70, 60, 50, 40, 0].forEach((v, i) =>
      addBand(v, Number(scale.value) * [1, .9, .8, .7, .6, .5, 0][i]));
  }
  resetBands();
  renderSubjects([
    {semester:"Semester 1", subject:"Mathematics", marks:78, max:100, credits:4},
    {semester:"Semester 1", subject:"Physics", marks:85, max:100, credits:3},
    {semester:"Semester 2", subject:"Programming", marks:69, max:100, credits:4}
  ]);
  if (!isSheet) {
    $$("tr", subjects).slice(2).forEach(row => row.remove());
    $$(".subjects input[data-key=semester]", root).forEach(n => n.remove());
  }
  const rules = $(".rules", root);
  rules.hidden = mode.value !== "marks";
  mode.addEventListener("change", () => {
    const rows = readRows(subjects);
    renderSubjects(rows); rules.hidden = mode.value !== "marks"; clear();
  });
  scale.addEventListener("change", () => {
    resetBands(); clear();
    $$("input[data-key=points]", subjects).forEach(n => n.max = scale.value);
  });
  $(".add-band", root).addEventListener("click", () => { addBand("", ""); clear(); });
  $(".add-subject", root).addEventListener("click", () => { addSubject(); clear(); });
  root.addEventListener("input", clear);
  function payload() {
    const rows = readRows(subjects);
    if (!isSheet) rows.forEach(r => r.semester = "Semester 1");
    return {scale: scale.value, mode: mode.value, rows, bands: readRows(bands)};
  }
  $(".calculate", root).addEventListener("click", async () => {
    try {
      const current = payload();
      const data = await (await post("/api/calculate", current)).json();
      displayMetrics(summary, [
        ["Total marks", data.marks + " / " + data.max],
        ["Percentage", data.percent.toFixed(2) + "%"],
        [isSheet ? "CGPA" : "SGPA / GPA", data.cgpa.toFixed(2) + " / " + data.scale]
      ]);
      if (isSheet) data.semesters.forEach(term =>
        summary.append(el("p", term.semester + " · SGPA " + term.sgpa.toFixed(2) + " · " + term.credits + " credits")));
      lastPayload = current;
      download.hidden = !isSheet;
    } catch (error) {
      summary.replaceChildren(el("p", error.message)); summary.classList.add("error");
      download.hidden = true;
    }
  });
  download.addEventListener("click", async () => {
    if (!lastPayload) return;
    try {
      const details = {name: $("#student-name").value, college: $("#college").value, roll: $("#roll").value};
      if (!details.name.trim()) throw new Error("Enter the student name first.");
      const response = await post("/api/marksheet", {...lastPayload, ...details});
      const url = URL.createObjectURL(await response.blob());
      const link = el("a"); link.href = url; link.download = "student-marksheet.pdf";
      document.body.append(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch (error) { summary.append(el("p", error.message)); }
  });
}
setupEditor($("#marks-editor"), false);
setupEditor($("#sheet-editor"), true);
function addTerm(name = "", sgpa = "", credits = "") {
  const row = el("tr");
  inputCell(row, "semester", name);
  inputCell(row, "sgpa", sgpa, "number", 0, Number($("#cgpa-scale").value));
  inputCell(row, "credits", credits, "number", 0.01);
  removeCell(row, () => $("#cgpa-result").replaceChildren());
  $("#cgpa-rows").append(row);
}
addTerm("Semester 1", 7.5, 20);
addTerm("Semester 2", 8, 22);
$("#add-term").addEventListener("click", () => addTerm());
$("#cgpa-rows").addEventListener("input", () => $("#cgpa-result").replaceChildren());
$("#cgpa-scale").addEventListener("input", () => $("#cgpa-result").replaceChildren());
$("#calc-cgpa").addEventListener("click", () => {
  const scale = Number($("#cgpa-scale").value), rows = readRows($("#cgpa-rows"));
  const valid = scale >= 1 && scale <= 100 && rows.length && rows.every(r =>
    r.semester.trim() && r.sgpa !== "" && r.credits !== "" &&
    Number(r.sgpa) >= 0 && Number(r.sgpa) <= scale && Number(r.credits) > 0);
  const result = $("#cgpa-result");
  if (!valid) { result.replaceChildren(el("p", "Enter valid SGPA and positive credits for each semester.")); return; }
  const credits = rows.reduce((sum, r) => sum + Number(r.credits), 0);
  const cgpa = rows.reduce((sum, r) => sum + Number(r.sgpa) * Number(r.credits), 0) / credits;
  displayMetrics(result, [["CGPA", cgpa.toFixed(2) + " / " + scale], ["Total credits", credits]]);
});
