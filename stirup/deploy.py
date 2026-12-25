#!/usr/bin/env python3
"""Put dist/site on fairflow.co.uk/stirup/ over SFTP, and start the pudding the first time.

Run on the Mac, after ./build.sh, with a Python that has paramiko (astro's .venv does):
  python stirup/deploy.py                                          upload the pages
  python stirup/deploy.py --create "Christmas 2027" NAME FILE      upload, then make the administrator and save the password in FILE

The administrator adds their own email address on the page, under Administrator.

Reads the [ssh] login from ~/.config/fairflow/hosting.toml, like astro's tools/deploy_sftp.py. The lists live in
~/stirup-data on the host, which this never touches.
"""
import argparse, pathlib, shlex, tomllib
import paramiko

ap = argparse.ArgumentParser()
ap.add_argument("--create", nargs=3, metavar=("TITLE", "NAME", "FILE"))
ap.add_argument("--remote", default="fairflow.co.uk/stirup", help="folder on the host, relative to its home")
args = ap.parse_args()

site = pathlib.Path(__file__).resolve().parent / "dist/site"
files = sorted(f for f in site.iterdir() if f.is_file())
if not files:
    raise SystemExit("Nothing to upload: run ./build.sh first")
cfg = tomllib.loads(pathlib.Path("~/.config/fairflow/hosting.toml").expanduser().read_text())["ssh"]
ssh = paramiko.SSHClient()
ssh.load_system_host_keys()
ssh.set_missing_host_key_policy(paramiko.WarningPolicy())
ssh.connect(cfg["host"], port=int(cfg.get("port", 22)), username=cfg["username"], password=cfg.get("password") or None, timeout=30)


def run(cmd: str) -> str:
    _, out, err = ssh.exec_command(cmd)
    text = out.read().decode()
    if out.channel.recv_exit_status():
        raise SystemExit(f"On the host: {err.read().decode() or text}")
    return text.strip()


run("mkdir -p " + shlex.quote(args.remote))
sftp = ssh.open_sftp()
for f in files:
    sftp.put(str(f), f"{args.remote}/{f.name}.new")
    sftp.posix_rename(f"{args.remote}/{f.name}.new", f"{args.remote}/{f.name}")
    print("uploaded", f.name)
if args.create:
    title, name, out = args.create
    out = pathlib.Path(out).expanduser()
    out.touch(mode=0o600, exist_ok=False)       # before the pudding is started, so the password is never lost
    out.write_text(f"https://{args.remote}/\nName: {name}\nPassword: {run(shlex.join(['php', f'{args.remote}/api.php', 'create', title, name]))}\n")
    print("The administrator's login is in", out)
