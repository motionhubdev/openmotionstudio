"""Prepare anonymous, video-only tasks, without source or scoring artifacts in task directories."""
from pathlib import Path
from hashlib import sha256
import json, shutil, subprocess, sys

web, dest = map(Path,sys.argv[1:])
cases = json.loads(Path(__file__).with_name('cases.json').read_text())
dest.mkdir(parents=True,exist_ok=False)
for i,c in enumerate(cases,1):
    source = web/'site/media'/c['file']
    if sha256(source.read_bytes()).hexdigest()!=c['sha256']:
        raise ValueError(c['id'])
    folder = dest/str(i)
    folder.mkdir()
    skills = Path(__file__).resolve().parents[3]/'skills'
    for name in ['oms', 'oms-video-breakdown', 'oms-video-recreate', 'oms-motion-extract']:
        shutil.copytree(skills/name, folder/'skills'/name,ignore=shutil.ignore_patterns('__pycache__'))
    subprocess.run(['ffmpeg','-nostdin','-v','error','-ss',str(c['start']),'-i',source,
        '-t',str(c['seconds']),'-map','0:v:0','-map','0:a:0','-map_metadata','-1','-map_chapters','-1',
        '-c:v','libx264','-crf','14','-preset','veryfast','-threads','3','-c:a','alac',folder/'reference.mp4'],check=True)
    print(i,sha256((folder/'reference.mp4').read_bytes()).hexdigest(),flush=True)
