@echo off
rem Runs from the top of the repo, so .venv and data\ sit there.
cd /d "%~dp0.."
if not exist .venv (
  echo Creating Python environment...
  py -3 -m venv .venv || python -m venv .venv
)
call .venv\Scripts\activate.bat
pip install -q -r src\requirements.txt
python src\app.py
pause
