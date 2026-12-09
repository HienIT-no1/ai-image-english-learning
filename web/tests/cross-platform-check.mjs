import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createRequire} from 'node:module';
const origin=process.env.WEB_TEST_ORIGIN;
assert.equal(process.env.WEB_TEST_ISOLATED,'1');
assert.ok(origin&&new URL(origin).hostname==='127.0.0.1'&&new URL(origin).port==='3001');
const backend='http://127.0.0.1:8011';
const auth=await (await fetch(backend+'/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'web_test_admin',password:'LensLearnTest123!'})})).json();
assert.ok(auth.access_token);
const read=async path=>{const r=await fetch(backend+path,{headers:{Authorization:'Bearer '+auth.access_token}});assert.ok(r.ok,path);return r.json()};
const users=await read('/admin/users?limit=100');
let learner;
for(const u of users.filter(u=>u.username.startsWith('mobileqa')).sort((a,b)=>b.user_id-a.user_id)){
  const detail=await read('/admin/users/'+u.user_id);
  if(detail.learning.quiz_runs>=5&&detail.learning.review_count>=46){learner=detail;break;}
}
assert.ok(learner,'Run the complete Android QA learning flow before the cross-platform check');
const words=await read('/vocabularies');
const nativeWord=words.filter(w=>w.word.startsWith('qamobilecrossplatform')).sort((a,b)=>b.vocabulary_id-a.vocabulary_id)[0];
assert.ok(nativeWord,'Run the Android QA admin test first');
assert.ok(nativeWord.meanings.some(m=>m.meaning_vi.includes('được sửa trên Android')));
const require=createRequire(process.env.PLAYWRIGHT_PACKAGE||'C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1130-87-0_26.1130.87.0_x64__3k8sg7r9htsxt/dependencies/node/node_modules/playwright/package.json');
const {chromium}=require('playwright');const browser=await chromium.launch({channel:'chrome',headless:true});
const page=await browser.newPage({viewport:{width:1440,height:1000}});page.setDefaultTimeout(30000);
const errors=[];page.on('pageerror',e=>errors.push(e.message));
try{
 await page.goto(origin+'/dang-nhap');await page.locator('.app-shell[data-ready="ready"]').waitFor();
 await page.getByLabel('Tên đăng nhập',{exact:true}).fill(learner.username);
 await page.getByLabel('Mật khẩu',{exact:true}).fill('LensLearnTest123!');
 await page.getByRole('button',{name:'Đăng nhập',exact:true}).click();await page.waitForURL(origin+'/');
 await page.goto(origin+'/tien-do');await page.getByRole('heading',{name:'Nhìn lại những bước tiến',exact:true}).waitFor();
 const progress=await (await page.request.get(origin+'/api/learning/me')).json();
 assert.equal(progress.review_count,learner.learning.review_count);assert.equal(progress.quiz_runs,learner.learning.quiz_runs);
 const card=page.locator('.stat-card').filter({hasText:'Tổng lượt luyện tập'});
 assert.match(await card.innerText(),new RegExp(String(progress.review_count)));
 await page.screenshot({path:'../.verification/full-2026-12-09/cross-platform-progress.png',fullPage:true});
 await page.goto(origin+'/tu-vung');await page.locator('.app-shell[data-ready="ready"]').waitFor();
 await page.getByLabel('Tìm từ vựng',{exact:true}).fill(nativeWord.word);
 const row=page.locator('.word-row').filter({has:page.getByText(nativeWord.word,{exact:true})});
 await row.waitFor();assert.match(await row.innerText(),/được sửa trên Android/);
 await row.locator('.word-label').click();
 await page.getByRole('dialog').waitFor();assert.match(await page.getByRole('dialog').innerText(),/Mobile changes are shared/);
 await page.screenshot({path:'../.verification/full-2026-12-09/cross-platform-word.png',fullPage:true});
 assert.deepEqual(errors,[]);
 const result={status:'passed',isolated_backend:true,mobile_to_web_progress:{review_count:progress.review_count,quiz_runs:progress.quiz_runs},android_admin_word_visible_on_web:true,web_admin_word_visible_on_android:'verified by FullFlowTest',browser_errors:errors};
 await fs.writeFile('../.verification/full-2026-12-09/cross-platform.json',JSON.stringify(result,null,2)+'\n');
 console.log('PASS: Android learning progress and Android admin word edits are visible to the same account on web.');
}finally{await browser.close()}
