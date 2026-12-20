from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile
import json
import unittest

from build import ROOT, build


class CatalogueTest(unittest.TestCase):
    def test_downloads(self):
        with TemporaryDirectory() as tmp:
            site = Path(tmp)
            build(site, False)
            folder = site / 'skills'
            index = json.loads((folder / 'index.json').read_text())
            cards = (folder / 'index.html').read_text()
            self.assertEqual(len(index['skills']), 4)
            for entry in index['skills']:
                archive = site / entry['url'].lstrip('/')
                page = (archive.parent / 'index.html').read_text()
                self.assertEqual(entry['id'] + '/index.html' in cards, bool(entry['command']))
                self.assertIn(archive.name, page)
                self.assertIn('解压后', page)
                self.assertEqual(archive.stat().st_size, entry['bytes'])
                self.assertEqual(sha256(archive.read_bytes()).hexdigest(), entry['sha256'])
                self.assertEqual('studio' in entry, bool(entry['command']))
                if entry['command']:
                    studio = entry['studio']
                    guide = (site / studio['url'].lstrip('/')).read_bytes()
                    self.assertEqual(len(guide), studio['bytes'])
                    self.assertEqual(sha256(guide).hexdigest(), studio['sha256'])
                    self.assertEqual(studio['manifest']['id'], entry['id'])
                    self.assertIn(b'study_reference', guide)
                with ZipFile(archive) as z:
                    source = ROOT / 'skills' / entry['name']
                    expected = {p.relative_to(source.parent).as_posix(): p.read_bytes()
                                for p in source.rglob('*') if p.is_file()}
                    self.assertEqual({f: z.read(f) for f in z.namelist()}, expected)
            build(site, True)
            self.assertEqual(index, json.loads((folder / 'index.json').read_text()))
            recreate = (folder / 'video-recreate/index.html').read_text()
            self.assertIn('--skill oms-video-recreate oms', recreate)
            self.assertNotIn('尚未发布', recreate)


if __name__ == '__main__':
    unittest.main()
