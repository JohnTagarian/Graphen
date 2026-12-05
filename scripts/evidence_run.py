"""Capture actual command output as logs, metadata and asciicast footage."""
from __future__ import annotations

import argparse
from datetime import datetime, timezone
import json
from pathlib import Path
import subprocess
import sys
import time


def write_index(root: Path):
    folder = root / "docs/evidence/sprint-02"
    records = []
    for path in sorted(folder.glob("*/*.json")):
        record = json.loads(path.read_text())
        if "terminal_recording" not in record:
            continue
        record["base"] = path.parent.name + "/"
        cast = path.parent / record["terminal_recording"]
        record["events"] = [json.loads(line) for line in cast.read_text().splitlines()[1:]]
        records.append(record)
    data = json.dumps(records).replace("</", "<\\/")
    page = '''<!doctype html><html lang="en"><meta charset="utf-8"><title>Graphen Sprint 2 Evidence</title>
<style>body{margin:0;background:#f4f6fa;color:#172033;font:16px system-ui}main{max-width:1200px;margin:36px auto;padding:24px}h1{font-size:32px}select,button{font:inherit;padding:10px;margin:8px 8px 8px 0}pre{background:#111827;color:#e5e7eb;padding:24px;border-radius:12px;min-height:420px;white-space:pre-wrap;overflow-wrap:anywhere}small{color:#475569}a{margin-right:20px}#meta{white-space:pre-wrap}input{width:100%}</style>
<main><h1>Graphen Studio · Sprint 2 evidence</h1><p>Actual command output. RED failures are retained as TDD evidence. GUI recordings are linked separately when available.</p>
<select id="run"></select><button id="play">Play terminal recording</button><button id="pause">Pause</button><select id="speed"><option value="1">1×</option><option value="4">4×</option><option value="16">16×</option></select>
<p id="meta"></p><p><a id="log">Raw log</a><a id="cast">Asciicast</a></p><input id="seek" type="range" min="0" max="100" value="0"><pre id="terminal"></pre><small>UTC timestamps; durations observed. This viewer does not rerun commands.</small></main>
<script>const runs=DATA;const $=id=>document.getElementById(id);let timer=null,start=0,cursor=0,selected=null;
const plain=s=>s.replace(/\\x1b\\[[0-?]*[ -/]*[@-~]/g,'').replace(/\\r/g,'');
function stop(){clearInterval(timer);timer=null}function show(t){const e=selected.events.filter(e=>e[0]<=t);$('terminal').textContent=e.map(e=>plain(e[2])).join('');$('terminal').scrollTop=$('terminal').scrollHeight;$('seek').value=t/Math.max(selected.elapsed_seconds,0.01)*100;cursor=t}
runs.forEach((r,i)=>{const o=document.createElement('option');o.value=i;o.textContent=r.task+' / '+r.name+' / exit '+r.exit_code+' / '+r.started_at;$('run').append(o)});
function select(){stop();selected=runs[+$('run').value];if(!selected)return;$('meta').textContent=selected.command.join(' ')+'\\nExit '+selected.exit_code+' · '+selected.elapsed_seconds+' seconds · commit '+selected.commit;$('log').href=selected.base+selected.log;$('cast').href=selected.base+selected.terminal_recording;show(selected.elapsed_seconds)}
$('run').onchange=select;$('pause').onclick=stop;$('play').onclick=()=>{stop();if(cursor>=selected.elapsed_seconds)cursor=0;start=performance.now()-cursor/+$('speed').value*1000;timer=setInterval(()=>{const t=(performance.now()-start)/1000*+$('speed').value;show(Math.min(t,selected.elapsed_seconds));if(t>=selected.elapsed_seconds)stop()},40)};$('seek').oninput=()=>{stop();show(+$('seek').value/100*selected.elapsed_seconds)};select();</script></html>'''
    (folder / "index.html").write_text(page.replace("DATA", data))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("task")
    parser.add_argument("name")
    parser.add_argument("command", nargs=argparse.REMAINDER)
    args = parser.parse_args()
    command = args.command[1:] if args.command[:1] == ["--"] else args.command
    if not command:
        parser.error("provide a command after --")
    root = Path(__file__).resolve().parents[1]
    folder = root / "docs/evidence/sprint-02" / args.task
    folder.mkdir(parents=True, exist_ok=True)
    started = datetime.now(timezone.utc)
    stamp = started.strftime("%Y%m%dT%H%M%S%fZ")
    stem = folder / f"{stamp}-{args.name}"
    begin = time.monotonic()
    header = {"version": 2, "width": 140, "height": 40, "timestamp": int(started.timestamp()),
              "title": f"{args.task}: {args.name}", "env": {"TERM": "xterm-256color"}}
    with stem.with_suffix(".log").open("w") as log, stem.with_suffix(".cast").open("w") as cast:
        cast.write(json.dumps(header) + "\n")
        prompt = "$ " + " ".join(command) + "\r\n"
        cast.write(json.dumps([0, "o", prompt]) + "\n")
        log.write(prompt.replace("\r", ""))
        process = subprocess.Popen(command, cwd=root, stdout=subprocess.PIPE,
                                   stderr=subprocess.STDOUT, text=True, bufsize=1)
        assert process.stdout is not None
        for line in process.stdout:
            log.write(line)
            log.flush()
            cast.write(json.dumps([round(time.monotonic() - begin, 4), "o", line.replace("\n", "\r\n")]) + "\n")
            cast.flush()
            print(line, end="", flush=True)
        code = process.wait()
        ending = f"\r\n[exit {code}]\r\n"
        cast.write(json.dumps([round(time.monotonic() - begin, 4), "o", ending]) + "\n")
        log.write(ending.replace("\r", ""))
    metadata = {"task": args.task, "name": args.name, "started_at": started.isoformat(),
                "elapsed_seconds": round(time.monotonic() - begin, 4), "exit_code": code,
                "command": command, "log": stem.with_suffix(".log").name,
                "terminal_recording": stem.with_suffix(".cast").name,
                "commit": subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=root, text=True).strip()}
    stem.with_suffix(".json").write_text(json.dumps(metadata, indent=2) + "\n")
    write_index(root)
    print(f"Evidence: {stem.relative_to(root)}.*", flush=True)
    return code


if __name__ == "__main__":
    sys.exit(main())
