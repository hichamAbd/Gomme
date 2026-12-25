# Gomme's backup program

A single Python file that keeps copies of Gomme's list on a home server. There is no password, by the owner's choice: anyone on the home network can read a copy, so the port must never be open to the internet.

## Install (Debian or similar, for the session that looks after the server)

If `/opt/gomme` already exists, this is an update: do steps 3 and 5 only, with `sudo systemctl restart gomme` at the end of step 3.

1. Check that Python is 3.9 or later: `python3 --version`. Nothing else is needed.
2. Check that port 8377 is free: `ss -ltn | grep 8377`. If it is taken, pick another one and change it in `gomme.service`; the owner then types `address:port` in Gomme.
3. Copy the program:
   ```
   sudo install -d /opt/gomme
   sudo install -m 644 gomme_keeper.py /opt/gomme/
   sudo install -m 644 gomme.service /etc/systemd/system/
   sudo systemctl daemon-reload
   sudo systemctl enable --now gomme
   ```
4. Open the port for the home network only, never for the internet. With ufw, for a home network in 192.168.1.x:
   `sudo ufw allow from 192.168.1.0/24 to any port 8377 proto tcp comment 'Gomme backup'`
5. Check from another computer at home: `curl -H 'X-Gomme: 1' http://SERVER:8377/hello` answers `{"app": "gomme", "v": 2}`.
6. If the server has its own notes (a CLAUDE.md), add a line: what this is, its port, and that its data is in `/var/lib/gomme`.

## Good to know

- Copies are in `/var/lib/gomme`, one file each, the newest 30. Include the folder in the server's own backups.
- Version 1 locked its copies with a password. They stay in the folder, and only the browser that made them can open them. `owner.json` belonged to version 1 and is no longer used.
- Websites cannot reach the program from a browser at home: every request needs a header that a page cannot send, and must use a home address.
