const paths={
 mic:'M9 5a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0z M5 10v2a7 7 0 0 0 14 0v-2 M12 19v3 M9 22h6',
 home:'M4 4h6v6H4z M14 4h6v6h-6z M4 14h6v6H4z M14 14h6v6h-6z',
 terms:'M3 5q4-2 9 1 5-3 9-1v15q-4-2-9 0-5-2-9 0z M12 6v14',
 trash:'M3 6h18 M5 6l1 15h12l1-15 M9 6V3h6v3 M10 10v7 M14 10v7',
 settings:'M3 6h4m4 0h10 M3 12h10m4 0h4 M3 18h4m4 0h10 M7 6a2 2 0 1 0 4 0 2 2 0 0 0-4 0 M13 12a2 2 0 1 0 4 0 2 2 0 0 0-4 0 M7 18a2 2 0 1 0 4 0 2 2 0 0 0-4 0',
 lock:'M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0v3 M12 14v3',
 upload:'M12 16V3m-5 5 5-5 5 5 M4 14v6h16v-6',
 down:'M12 3v13m-5-5 5 5 5-5 M4 15v6h16v-6',
 search:'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0 M15 15l6 6',
 sort:'M4 6h10 M4 11h7 M4 16h4 M18 4v16m-4-4 4 4 4-4',
 next:'m9 5 7 7-7 7',back:'m15 5-7 7 7 7',
 play:'M7 4v16l13-8z',pause:'M8 5v14 M16 5v14',stop:'M5 5h14v14H5z',
 wave:'M3 10v4 M7 6v12 M12 2v20 M17 6v12 M21 10v4',
 flag:'M5 21V4c4-4 10 4 15 0v10c-5 4-11-4-15 0',
 pen:'M4 16 16 4l4 4-12 12-5 1z M13 7l4 4',
 calendar:'M4 5h16v16H4z M8 3v4 M16 3v4 M4 10h16',
 sparkle:'M10 3q0 9 8 9-8 0-8 9 0-9-8-9 8 0 8-9 M19 2v6 M16 5h6',
 info:'M21 12a9 9 0 1 0-18 0 9 9 0 1 0 18 0 M12 11v5 M12 7v.3',
 plus:'M12 4v16 M4 12h16',x:'m6 6 12 12M6 18 18 6',up:'M12 20V4m-7 7 7-7 7 7',
 demo:'M3 6q0-2 2-2h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2z M10 9v6l5-3z'
}
export const ico=k=>'<svg aria-hidden="true" viewBox="0 0 24 24"><path d="'+paths[k]+'"/></svg>'
export const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
export const btn=(a,label,icon='',cls='light',val='')=>'<button class="'+cls+'" data-act="'+a+'" data-v="'+esc(val)+'">'+(icon?ico(icon):'')+esc(label)+'</button>'
export const size=b=>b<1e6?(b/1000).toFixed(1)+' KB':b<1e9?(b/1e6).toFixed(1)+' MB':(b/1e9).toFixed(2)+' GB'
export const date=d=>new Date(d).toLocaleString('zh-CN',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false})
export const art='<svg class="art" viewBox="0 0 138 100" aria-hidden="true"><g stroke="#91afa5" stroke-width="1.6" fill="#e0eee8"><rect x="36" y="16" width="62" height="72" rx="9" transform="rotate(-12 67 50)"/><rect x="46" y="12" width="60" height="76" rx="9" fill="white" transform="rotate(8 76 50)"/></g><path d="M62 30l30 4m-31 6 22 3m-24 7 31 4" stroke="#a4beb4" stroke-width="3.5" stroke-linecap="round"/><rect x="21" y="53" width="64" height="33" rx="11" fill="#146355"/><path d="M34 68v4m6-9v13m6-10v8m6-15v21m6-16v12m6-10v7m6-5v3" stroke="#faf9ed" stroke-width="3" stroke-linecap="round"/><circle cx="103" cy="74" r="10" fill="#ff855d" stroke="white" stroke-width="3"/><path d="M16 33h10m-5-5v10m91-24h12m-6-6v12" stroke="#df8964" stroke-linecap="round" stroke-width="2"/></svg>'

