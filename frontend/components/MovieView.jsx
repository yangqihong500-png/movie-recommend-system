'use client';
import {useEffect, useRef, useState} from 'react';

export default function MovieView() {
  const [id,setId]=useState(''); const [result,setResult]=useState(null); const [notice,setNotice]=useState(null); const [loading,setLoading]=useState(false); const controller=useRef(null);
  async function load(value, updateUrl=true) {
    controller.current?.abort();
    if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value))) {setResult(null);setNotice('用户 ID 必须是正整数。');setLoading(false);return;}
    const request=new AbortController();controller.current=request;setLoading(true);setResult(null);setNotice(null);
    try {
      const response=await fetch(`/api/recommendations?userId=${encodeURIComponent(value)}`,{signal:request.signal});
      const data=await response.json(); if(!response.ok) throw new Error(data.error || '查询失败，请稍后重试。');
      setResult(data); if(updateUrl) history.replaceState(null,'',`/recommend?userId=${encodeURIComponent(value)}`);
    } catch(error) {if(error.name!=='AbortError')setNotice(error.message || '无法连接服务。');}
    finally {if(!request.signal.aborted)setLoading(false);}
  }
  useEffect(()=>{const value=new URLSearchParams(window.location.search).get('userId');if(value!==null){setId(value);load(value,false)} return ()=>controller.current?.abort()},[]);
  function submit(e){e.preventDefault();load(id.trim())}
  return <div className="shell"><header><a className="brand" href="/"><span className="brand-icon">▶</span> 片刻 <small>FILM PICKS</small></a><span className="header-label">MOVIELENS · PERSONAL PICKS</span></header>
    <main><section className="hero"><div className="hero-copy"><div className="eyebrow"><span/> YOUR NEXT GREAT WATCH</div><h1>好电影，<br/><em>恰好为你。</em></h1><p>每一次评分，都是你独特的观影品味。<br/>输入用户 ID，看看为你准备了哪些电影。</p><form onSubmit={submit}><label htmlFor="userId">用户 ID <span>USER ID</span></label><div className="search-row"><input id="userId" value={id} onChange={e=>setId(e.target.value)} inputMode="numeric" placeholder="例如 1" autoComplete="off" required/><button type="submit" disabled={loading}>{loading?'正在寻找':'发现推荐'} <b>↗</b></button></div><div className="hint">已有用户 ID 范围：1–610 <button type="button" onClick={()=>{setId('1');load('1')}}>试试用户 1 →</button></div></form></div><div className="hero-art" aria-hidden="true"><div className="orbit orbit-one"/><div className="orbit orbit-two"/><div className="film-disc"><div className="disc-center">✦</div></div><span className="art-tag">A LITTLE<br/>MORE CINEMA.</span><span className="art-index">01 / 610</span></div></section>
    <section className="results" aria-live="polite"><div className="section-heading"><div><div className="eyebrow"><span/> CURATED FOR YOU</div><h2>你的专属片单</h2><p>{loading?'正在准备你的片单…':result?`为用户 ${result.userId} 精选的 ${result.recommendations.length} 部电影`:notice?'暂时没有显示推荐结果。':'输入用户 ID，开启下一场观影。'}</p></div><span className="section-index">THE COLLECTION / 01</span></div>{!result && <div className="empty"><div className="empty-icon">✳</div><strong>{loading?'正在寻找':notice?'没有找到片单':'好故事，正在等你'}</strong><p>{loading?'请稍候，我们正在准备你的片单。':notice || '输入上方用户 ID，发现属于你的电影推荐。'}</p></div>}<div className="cards">{result?.recommendations.map((movie,index)=><article className="card" key={`${movie.movieId}-${index}`}><span className="number">{String(index+1).padStart(2,'0')}</span><div className="card-details"><h3>{movie.title || `电影 #${movie.movieId}（片名暂缺）`}</h3><div className="genres">{(movie.genres?movie.genres.split('|'):['类型暂缺']).map((g,i)=><span key={i}>{g}</span>)}</div></div><div className="score"><span>预测评分</span><strong>{Number(movie.rating).toFixed(2)}</strong></div></article>)}</div></section></main><footer><span>片刻 <i>·</i> 为每一份喜欢，找到下一部电影。</span><span>POWERED BY SPARK ALS &amp; MOVIELENS</span></footer></div>;
}
