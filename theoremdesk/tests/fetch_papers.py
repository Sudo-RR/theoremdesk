"""Explicit network step. Fetch only pinned public papers into a private cache."""
import hashlib
import json
from pathlib import Path
import re
import sys
import time
import urllib.request


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        raise ValueError('Unexpected redirect')


def fetch(cache):
    cache.mkdir(exist_ok=True, parents=True)
    client = urllib.request.build_opener(NoRedirect)
    records = json.loads(Path(__file__).with_name('papers.json').read_text('utf8'))['papers']
    if len(records) > 30:
        raise ValueError('Unexpected manifest size')
    for item in records:
        identifier = item['id']
        if not re.fullmatch(r'\d{4}\.\d{4,5}', identifier):
            raise ValueError('Invalid identifier')
        path = cache / (identifier + '.pdf')
        if path.exists():
            data = path.read_bytes()
        else:
            time.sleep(4)
            with client.open('https://arxiv.org/pdf/' + identifier, timeout=30) as response:
                data = response.read(16_000_001)
        if len(data) > 16_000_000 or not data.startswith(b'%PDF-') or hashlib.sha256(data).hexdigest() != item['sha256']:
            raise ValueError('Unexpected revision for ' + identifier + '. Do not relabel silently.')
        if not path.exists():
            with path.open('xb') as out:
                out.write(data)


if __name__ == '__main__':
    fetch(Path(sys.argv[1]))

