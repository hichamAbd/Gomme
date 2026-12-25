# Gomme's backup program

A single Python file that keeps encrypted copies of Gomme's list on a home server. It never sees the password or what the list contains.

## Install (Debian or similar, for the session that looks after the server)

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
5. Check from another computer at home: `curl -H 'X-Gomme: 1' http://SERVER:8377/hello` answers `{"app": "gomme", "salt": null}`. `null` means that nobody has set up a backup yet.
6. If the server has its own notes (a CLAUDE.md), add a line: what this is, its port, and that its data is in `/var/lib/gomme`.

## Good to know

- Copies are in `/var/lib/gomme`, one file each, the newest 30. Include the folder in the server's own backups.
- The first browser that connects sets the password. To start over: `sudo systemctl stop gomme`, delete `/var/lib/gomme/owner.json`, `sudo systemctl start gomme`. The old copies stay but only the old password opens them.
- The clocks of the PC and of the server must agree within 10 minutes.
- The connection is plain http, on purpose: the content is already encrypted, and each request is signed. The signing key itself crosses the home network once, during the first setup.
- To update, replace `/opt/gomme/gomme_keeper.py` and run `sudo systemctl restart gomme`.
