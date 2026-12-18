"""Read only the pinned pages of one cached, open-access research PDF."""
import hashlib
import json
from pathlib import Path
import sys
from pypdf import PdfReader


def extract(record, cache):
    pdf = cache / (record['id'] + '.pdf')
    if pdf.stat().st_size > 16_000_000 or hashlib.sha256(pdf.read_bytes()).hexdigest() != record['sha256']:
        raise ValueError('Unexpected paper revision')
    reader = PdfReader(pdf)
    passages = []
    for p in record['evidence']:
        raw = reader.pages[p['page'] - 1].extract_text()
        snippet = raw[p['start']:p['end']]
        if hashlib.sha256(snippet.encode()).hexdigest() != p['sha256']:
            raise ValueError('Extraction drift on ' + record['id'])
        passages.append(snippet)
    return passages


if __name__ == '__main__':
    print(json.dumps(extract(json.loads(sys.argv[1]), Path(sys.argv[2]))))
