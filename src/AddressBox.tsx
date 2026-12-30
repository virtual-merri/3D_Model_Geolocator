import React, { useRef, useState } from 'react';
import { findAddress, Found } from './search';

export function AddressBox(p: { near: { lat: number; lon: number }; onPick: (f: Found | null) => void }) {
  const [text, setText] = useState('');
  const [list, setList] = useState<Found[]>([]);
  const [msg, setMsg] = useState('');
  const run = useRef(0);
  const stop = useRef<AbortController | null>(null);
  const clear = () => { stop.current?.abort(); run.current++; setList([]); setMsg(''); };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    clear(); p.onPick(null);
    const mine = run.current;
    setMsg('Searching nearby…');
    const ctl = stop.current = new AbortController();
    try {
      const found = await findAddress(text, p.near, ctl.signal, all => mine === run.current && setMsg(all ? 'Searching all of Victoria, which can be slow. Adding the suburb and moving the map near it helps.' : 'Searching further out…'));
      if (mine !== run.current) return;
      setList(found); setMsg(found.length ? '' : 'No address found. Try the street number and street name.');
      if (found.length === 1) { p.onPick(found[0]); setList([]); }
    } catch (err: any) { if (mine === run.current) setMsg(`Address search failed (${err.message}).`); }
  };
  return (
    <form className="search" onSubmit={submit} onKeyDown={e => e.key === 'Escape' && clear()}>
      <input type="search" aria-label="Address search" placeholder="Search address, e.g. 90 Bell St Coburg" value={text} onChange={e => { setText(e.target.value); clear(); if (!e.target.value) p.onPick(null); }} />
      <button type="submit">Search</button>
      {(list.length > 0 || msg) && <ul>
        {msg && <li>{msg}</li>}
        {list.map(f => <li key={f.label}><button type="button" onClick={() => { p.onPick(f); setText(f.label); clear(); }}>{f.label}</button></li>)}
      </ul>}
    </form>
  );
}
