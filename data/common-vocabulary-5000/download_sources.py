"""Download explicitly licensed dictionary/frequency data, never executable code."""
import concurrent.futures
import hashlib
import json
import re
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent / 'sources'
ROOT.mkdir(parents=True, exist_ok=True)


def get(url):
    return urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent':'LensLearn/1.0 vocabulary preparation'}), timeout=45)


def download(name, url):
    target = ROOT / name
    if target.exists() and target.stat().st_size > 0:
        data = target.read_bytes()
        return {'file':name,'url':url,'bytes':len(data),'sha256':hashlib.sha256(data).hexdigest()}
    partial = target.with_suffix(target.suffix + '.partial')
    total = 0
    with get(url) as response, partial.open('wb') as output:
        headers = {key:response.headers.get(key) for key in ('ETag','Last-Modified','Content-Length')}
        while chunk := response.read(1024*1024):
            output.write(chunk)
            total += len(chunk)
            if total % (5*1024*1024) < 1024*1024:
                print(f'{name}: {total // (1024*1024)} MiB', flush=True)
    partial.replace(target)
    print(f'Downloaded {name}: {total} bytes', flush=True)
    return {'file':name,'url':url,'bytes':total,'headers':headers,'sha256':hashlib.sha256(target.read_bytes()).hexdigest()}


def main():
    page_url = 'https://kaikki.org/viwiktionary/rawdata.html'
    with get(page_url) as response:
        html = response.read().decode('utf-8')
    (ROOT/'kaikki-source-page.html').write_text(html,encoding='utf-8')
    links = re.findall(r'href="([^"]+)"', html)
    candidates = [urllib.parse.urljoin(page_url, link) for link in links
                  if link.endswith('.jsonl.gz') or link.endswith('raw-wiktextract-data.jsonl.gz')]
    assert len(candidates)==1,candidates
    repo='hermitdave/FrequencyWords'
    with get(f'https://api.github.com/repos/{repo}/commits/master') as response:
        revision=json.load(response)['sha']
    base=f'https://raw.githubusercontent.com/{repo}/{revision}/'
    jobs=[('viwiktionary.jsonl.gz',candidates[0]),
          ('en_50k.txt',base+'content/2018/en/en_50k.txt'),
          ('frequency-README.txt',base+'README.md'),
          ('frequency-code-LICENSE.txt',base+'LICENSE'),
          ('CC-BY-SA-4.0.txt','https://creativecommons.org/licenses/by-sa/4.0/legalcode.txt')]
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        results=list(pool.map(lambda job:download(*job),jobs))
    metadata={'dictionary_page':page_url,'dictionary_index':'https://kaikki.org/viwiktionary/',
              'frequency_repository':f'https://github.com/{repo}','frequency_revision':revision,
              'files':results}
    (ROOT/'manifest.json').write_text(json.dumps(metadata,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    print(json.dumps({'status':'downloaded','files':len(results),'frequency_revision':revision}),flush=True)


if __name__=='__main__':
    main()
