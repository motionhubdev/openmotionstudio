"""Prepare anonymous, local-only work folders from verified public WebM files."""
import hashlib
import json
import shutil
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
CASES = json.loads((HERE/'cases.json').read_text())


def prepare(media, root, cli, holdout=False):
    root.mkdir(parents=True, exist_ok=False)
    cases = CASES + (json.loads((HERE/'holdout.json').read_text()) if holdout else [])
    for i, case in enumerate(cases, 1):
        source = media/(case['id']+case.get('extension','.webm'))
        if hashlib.sha256(source.read_bytes()).hexdigest() != case['sha256']:
            raise ValueError(f'Source changed: {source}')
        work = root/str(i)
        work.mkdir()
        shutil.copytree(HERE.parents[2]/'skills', work/'skills')
        shutil.copy2(cli, work/'oms')
        subprocess.run(['ffmpeg','-v','error','-ss',str(case['start']),'-i',source,
            '-t',str(case['seconds']),'-map','0:v:0','-map','0:a:0','-map_metadata','-1',
            '-map_chapters','-1','-c:v','libx264','-threads','3','-preset','veryfast',
            '-crf','14','-af','aresample=async=1:first_pts=0,apad','-c:a','alac',
            work/'reference.mp4'], check=True)


if __name__ == '__main__':
    prepare(*map(Path,sys.argv[1:4]), holdout='--holdout' in sys.argv[4:])
