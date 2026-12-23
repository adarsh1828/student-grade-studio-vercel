# Grade Studio

A Flask and HTML/CSS/JavaScript version of the Student Grade Predictor, designed for Vercel.

## Features

- Grade prediction from study-time category and two period grades
- Subject marks tally and credit-weighted GPA
- Credit-weighted CGPA from semester SGPAs
- Editable grading thresholds or manually entered grade points
- Multi-semester PDF marksheet download

The prediction model uses the original linear regression coefficients exported from the Streamlit project. The original UCI dataset uses first- and second-period grades. The UI uses Winter and Summer labels as requested. Grades are on a 0–20 scale. Predictions are estimates.

The grading thresholds are examples. Set them to your institution's rules or enter grade points directly. PDF marksheets are unofficial summaries.

Dataset: [UCI Student Performance](https://doi.org/10.24432/C5TG7T), Paulo Cortez, CC BY 4.0.

## Run locally on Windows

Open a terminal in this folder and run:

```powershell
python -m pip install -r requirements.txt
python app.py
```

Open http://127.0.0.1:5000.

## Deploy on Vercel

1. Put the contents of this folder at the root of a GitHub repository.
2. In Vercel, choose Add New Project and import that repository.
3. Select the Flask framework preset if it is not detected automatically.
4. Keep the root directory at the repository root and select Deploy.

The app has no required environment variables. Vercel serves the public assets and runs the Flask entrypoint.
