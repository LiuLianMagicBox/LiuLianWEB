async function r(e,n){const t=await fetch(`/api/cf/${e}`,n),o=await t.json();if(!t.ok)throw new Error(o.error||`HTTP ${t.status}`);return o}function c(e){if(!e||e.childElementCount)return;e.innerHTML=`<section class="section">
    <h2>連接 Cloudflare 網域</h2>
    <form>
      <div class="form-group">
        <label for="website-select">啟用中嘅網域</label>
        <select id="website-select" disabled required><option value="">請選擇網域</option></select>
      </div>
      <button type="submit" id="connect-btn" class="btn btn-primary" disabled>連接網域</button>
    </form>
    <p role="status">載入網域清單中...</p>
  </section>`;const n=e.querySelector("select"),t=e.querySelector("button"),o=e.querySelector("[role=status]");n.addEventListener("change",()=>{t.disabled=!n.value}),e.querySelector("form").addEventListener("submit",s=>{s.preventDefault(),!t.disabled&&n.value&&l(n,t,o)}),i(n,o)}async function i(e,n){try{const t=await r("zones");if(!t.length){n.textContent="冇啟用中嘅網域。";return}for(const{id:o,name:s}of t)e.add(new Option(s,o));e.disabled=!1,n.textContent=""}catch(t){n.textContent=`未能載入網域清單：${t.message}`}}async function l(e,n,t){const{value:o,text:s}=e.selectedOptions[0];n.disabled=e.disabled=!0,t.textContent="正在提交連接請求...";try{const a=await r("connect",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({zoneId:o,domainName:s})});t.textContent=a.message}catch(a){t.textContent=`未能提交連接請求：${a.message}`}finally{n.disabled=e.disabled=!1}}export{c as m};
