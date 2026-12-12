# Security policy

Shinkansen 3D is a static web page: it has no server, no accounts and collects no user data. It only reads public JSON files and map tiles.

## Reporting a vulnerability

Please **do not open a public issue**. Use GitHub's private vulnerability reporting ("Security" tab → "Report a vulnerability") on this repository.
Include steps to reproduce and the impact. Expect an acknowledgement within a few days.

## Scope notes

In scope: a way to run script in the page through data it reads (a timetable, a status message, the address), leaking the position of a
user (the "stations near me" location never leaves the browser), a dependency with a known vulnerability that is reachable from the page.

Not vulnerabilities: positions being estimates and not GPS; a wrong timetable; the page reading from a data address you set yourself.

## Supported versions

Only the latest release receives fixes.
