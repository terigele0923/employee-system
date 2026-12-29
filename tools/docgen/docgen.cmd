@echo off
setlocal
if not defined DOCGEN_NODE_HOME set "DOCGEN_NODE_HOME=%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\node"
"%DOCGEN_NODE_HOME%\bin\node.exe" "%~dp0run.mjs" %*
exit /b %ERRORLEVEL%
