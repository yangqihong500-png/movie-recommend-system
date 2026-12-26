const form = document.querySelector('#search');
const input = document.querySelector('#userId');
const message = document.querySelector('#message');
const cards = document.querySelector('#cards');
const subtitle = document.querySelector('#subtitle');
const button = form.querySelector('button[type=submit]');
let controller;
function setMessage(title, detail) {message.hidden = false; message.replaceChildren(); const icon=document.createElement('div'); icon.className='empty-icon'; icon.textContent='✳'; const strong=document.createElement('strong'); strong.textContent=title; const p=document.createElement('p'); p.textContent=detail; message.append(icon,strong,p);}
async function load(id, updateUrl=true) {
  if (controller) controller.abort();
  cards.replaceChildren();
  if (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id))) {subtitle.textContent='请输入有效的用户 ID。'; setMessage('无法查询', '用户 ID 必须是正整数。'); return;}
  controller=new AbortController(); button.disabled=true; button.firstChild.textContent='正在寻找 ';
  subtitle.textContent=`正在为用户 ${id} 寻找电影…`; setMessage('正在寻找', '请稍候，我们正在准备你的片单。');
  try {
    const response=await fetch(`/api/recommendations?userId=${encodeURIComponent(id)}`, {signal: controller.signal});
    const data=await response.json(); if (!response.ok) throw new Error(data.error || '查询失败，请稍后重试。');
    if(updateUrl) history.replaceState(null,'',`/recommend?userId=${encodeURIComponent(id)}`);
    message.hidden=true; subtitle.textContent=`为用户 ${data.userId} 精选的 ${data.recommendations.length} 部电影`;
    data.recommendations.forEach((movie, index) => {
      const card=document.createElement('article'); card.className='card';
      const num=document.createElement('span'); num.className='number'; num.textContent=String(index+1).padStart(2,'0');
      const details=document.createElement('div'); details.className='card-details';
      const title=document.createElement('h3'); title.textContent=movie.title || `电影 #${movie.movieId}（片名暂缺）`;
      const genres=document.createElement('div'); genres.className='genres'; (movie.genres ? movie.genres.split('|') : ['类型暂缺']).forEach(g=>{const tag=document.createElement('span');tag.textContent=g;genres.append(tag)}); details.append(title, genres);
      const score=document.createElement('div'); score.className='score'; const label=document.createElement('span'); label.textContent='预测评分'; const value=document.createElement('strong'); value.textContent=Number(movie.rating).toFixed(2); score.append(label,value); card.append(num,details,score);cards.append(card);
    });
  } catch (error) {if(error.name==='AbortError') return; subtitle.textContent='暂时没有显示推荐结果。'; setMessage('没有找到片单',error.message);}
  finally {if (!controller.signal.aborted) {button.disabled=false;button.firstChild.textContent='发现推荐 ';}}
}
form.addEventListener('submit', e=>{e.preventDefault();load(input.value.trim())});
document.querySelector('#try-example').addEventListener('click',()=>{input.value='1'; load('1')});
const initial=new URLSearchParams(location.search).get('userId'); if(initial!==null){input.value=initial;load(initial,false)}
