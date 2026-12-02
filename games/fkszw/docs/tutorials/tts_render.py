#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""tts_render.py — 逐句 edge-tts 合成 + ffprobe 量时长（并发）
用法: python tts_render.py <narration.json> <out_dir> [--voice zh-CN-XiaoxiaoNeural] [--jobs 6]
输出: out_dir/s000.mp3 ... + manifest.json [{i,frame,text,file,dur}]

- 已存在的 mp3 自动跳过（断点续跑）
- 并发 = asyncio 多路 edge-tts；ffprobe 量时长放线程池，不挡事件循环
"""
import sys, os, json, asyncio, subprocess, argparse, time
from concurrent.futures import ThreadPoolExecutor

def probe_dur(p):
    r = subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration',
                        '-of', 'csv=p=0', p], capture_output=True, text=True)
    return float(r.stdout.strip())

async def synth_one(sem, text, out, voice, loop, pool):
    import edge_tts
    for attempt in range(4):
        try:
            async with sem:
                await edge_tts.Communicate(text, voice).save(out)
            if os.path.getsize(out) > 0:
                dur = await loop.run_in_executor(pool, probe_dur, out)
                return dur
        except Exception as e:
            if attempt == 3:
                raise
            await asyncio.sleep(1.5 * (attempt + 1))
    raise RuntimeError('empty tts output: ' + out)

async def run(data, outdir, voice, jobs):
    os.makedirs(outdir, exist_ok=True)
    sem = asyncio.Semaphore(jobs)
    loop = asyncio.get_event_loop()
    with ThreadPoolExecutor(max_workers=4) as pool:
        tasks, meta = [], []
        for i, s in enumerate(data['sentences']):
            fp = os.path.join(outdir, 's%03d.mp3' % i)
            meta.append((i, s, fp))
            if os.path.exists(fp) and os.path.getsize(fp) > 0:
                tasks.append(loop.run_in_executor(pool, probe_dur, fp))
            else:
                tasks.append(synth_one(sem, s['text'], fp, voice, loop, pool))
        durs = await asyncio.gather(*tasks)
    man = []
    for (i, s, fp), dur in zip(meta, durs):
        man.append({'i': i, 'frame': s['frame'], 'text': s['text'],
                    'file': os.path.basename(fp), 'dur': round(dur, 3)})
    return man

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('narration'); ap.add_argument('outdir')
    ap.add_argument('--voice', default='zh-CN-XiaoxiaoNeural')
    ap.add_argument('--jobs', type=int, default=6)
    a = ap.parse_args()
    data = json.load(open(a.narration, encoding='utf-8'))
    t0 = time.time()
    man = asyncio.run(run(data, a.outdir, a.voice, a.jobs))
    json.dump(man, open(os.path.join(a.outdir, 'manifest.json'), 'w', encoding='utf-8'),
              ensure_ascii=False, indent=1)
    print('\n[tts] %d clips in %.1fs, total voice %.1fs -> %s' % (
        len(man), time.time() - t0, sum(m['dur'] for m in man),
        os.path.join(a.outdir, 'manifest.json')))

if __name__ == '__main__':
    main()
