import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createRequire} from 'node:module';

// Use the host's bundled Playwright, or set PLAYWRIGHT_PACKAGE to another install.
const require = createRequire(process.env.PLAYWRIGHT_PACKAGE || 'C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1130-87-0_26.1130.87.0_x64__3k8sg7r9htsxt/dependencies/node/node_modules/playwright/package.json');
const {chromium} = require('playwright');
const origin = process.env.WEB_TEST_ORIGIN;
assert.equal(process.env.WEB_TEST_ISOLATED,'1','Run only with the disposable backend and WEB_TEST_ISOLATED=1');
assert.ok(origin && new URL(origin).hostname==='127.0.0.1' && new URL(origin).port!=='3000','Use a separate loopback test web server');
const expectedWords=Number(process.env.WEB_TEST_WORDS||5000),expectedTopics=Number(process.env.WEB_TEST_TOPICS||27);
await fs.mkdir('test-results',{recursive:true});
const browser = await chromium.launch({channel:'chrome',headless:true});
const context = await browser.newContext({viewport:{width:1440,height:1080},reducedMotion:'reduce'});
const page = await context.newPage();
page.setDefaultTimeout(15000);
page.setDefaultNavigationTimeout(60000);
const errors=[];page.on('pageerror',error=>errors.push(error.message));
const passed=[];
const note = name=>{passed.push(name);console.log('PASS',name);};
const read = async path=>{const r=await page.request.get(`${origin}/api/${path}`);assert.equal(r.ok(),true,`${path}: ${r.status()}`);return r.json();};
const goto = async path=>{
  await page.goto(origin+path,{waitUntil:'domcontentloaded'});
  if(path!=='/does-not-exist')await page.locator('.app-shell[data-ready="ready"]').waitFor({timeout:30000});
};
const login = async username=>{
  await goto('/dang-nhap');
  await page.getByLabel('Tên đăng nhập',{exact:true}).fill(username);
  await page.getByLabel('Mật khẩu',{exact:true}).fill('LensLearnTest123!');
  await page.getByRole('button',{name:'Đăng nhập',exact:true}).click();
  await page.waitForURL(origin+'/');
  await page.getByRole('heading',{name:/Chào Web/}).waitFor();
};

async function checkRecognitionHistory() {
  await goto('/nhan-dien');
  await page.getByRole('heading',{name:'Thế giới là lớp học của bạn',exact:true}).waitFor();
  const invalid=await page.request.post(`${origin}/api/ai/detect/realtime`,{headers:{Origin:origin},multipart:{file:{name:'invalid.png',mimeType:'image/png',buffer:Buffer.from('not an image')}}});
  assert.equal(invalid.status(),400);
  note('image recognition screen works and forwards invalid image rejection from FastAPI');

  const photoFixture = '../backend/tests/fixtures/red_apple.jpg';
  await page.route('https://res.cloudinary.com/lenslearn-test/**', route => route.fulfill({
    path:photoFixture, contentType:'image/jpeg',
  }));
  await page.locator('input[type=file]').setInputFiles(photoFixture);
  const slider=page.locator('input[type=range]');
  await slider.focus();await slider.press('Home');
  const minimum=Number(await slider.getAttribute('min'));
  const sliderStep=Number(await slider.getAttribute('step')||1);
  for(let i=minimum;i<35;i+=sliderStep)await slider.press('ArrowRight');
  assert.equal(await slider.inputValue(),'35');
  const detectionResponse=page.waitForResponse(r=>r.url().includes('/api/ai/detect/capture')&&r.request().method()==='POST',{timeout:95000});
  await page.getByRole('button',{name:'Khám phá từ trong ảnh',exact:true}).click();
  const real=await detectionResponse;assert.equal(real.status(),200);const detections=await real.json();
  assert.ok(detections.detections.some(d=>d.label.toLowerCase()==='apple'));
  assert.ok(!detections.detections.some(d=>d.label.toLowerCase()==='pomegranate'));
  assert.ok(detections.image_id);
  assert.match(detections.image_url,/^https:\/\/res\.cloudinary\.com\/lenslearn-test\//);
  await page.getByText('apple',{exact:true}).first().waitFor();
  const history = await read('ai/history');
  assert.equal(history.items[0].image_id,detections.image_id);
  const repeated = await page.request.post(`${origin}/api/ai/detect/capture?conf=0.35&source_type=UPLOAD`, {
    timeout:95000, headers:{Origin:origin}, multipart:{file:{name:'red_apple.jpg',mimeType:'image/jpeg',buffer:await fs.readFile(photoFixture)}},
  });
  assert.equal(repeated.status(),200);
  const repeatedImage = await repeated.json();
  assert.notEqual(repeatedImage.image_id,detections.image_id);
  await goto('/nhan-dien');
  const viewport = page.viewportSize();
  await page.setViewportSize({width:390,height:844});
  await page.getByRole('button',{name:'Lịch sử nhận diện',exact:true}).click();
  const photo = page.locator(`.recognition-history-grid [data-image-id="${detections.image_id}"]`);
  await photo.waitFor();
  const anotherPhoto = page.locator(`.recognition-history-grid [data-image-id="${repeatedImage.image_id}"]`);
  await anotherPhoto.waitFor();
  const [firstBox,secondBox] = await Promise.all([photo.boundingBox(),anotherPhoto.boundingBox()]);
  assert.ok(firstBox && secondBox && firstBox.y === secondBox.y && firstBox.x !== secondBox.x);
  await page.waitForFunction(id=>document.querySelector(`[data-image-id="${id}"] img`)?.naturalWidth>0,detections.image_id);
  await photo.click();
  await page.getByRole('heading',{name:'Chi tiết ảnh nhận diện',exact:true}).waitFor();
  await page.locator('#recognition-history').getByText('apple',{exact:true}).first().waitFor();
  assert.equal((await read('ai/history/words')).items.filter(item=>item.word.toLowerCase()==='apple').length,1);
  if (viewport) await page.setViewportSize(viewport);
  await page.getByRole('button',{name:'Quay lại danh sách ảnh',exact:true}).click();
  await page.getByRole('button',{name:'Xem tất cả từ đã nhận diện',exact:true}).click();
  await page.locator('#recognition-history').getByText('apple',{exact:true}).first().waitFor();
  const historyGuest=await browser.newContext();
  assert.equal((await historyGuest.request.get(`${origin}/api/ai/history`)).status(),401);
  await historyGuest.close();
  note('Actual YOLO recognized the photo, and authenticated photo and word history persisted across reload');
}

try {
  if (process.env.WEB_TEST_RECOGNITION_ONLY === '1') {
    await login('web_test_admin');
    await checkRecognitionHistory();
  } else {
  await goto('/');
  const initialWords=await read('vocabularies'),initialTopics=await read('topics');
  const baseline=JSON.parse(await fs.readFile('../data/common-vocabulary-5000/catalog_before.json','utf8'));
  const addition=JSON.parse(await fs.readFile('../data/common-vocabulary-5000/selected_words.json','utf8'));
  const requiredWords=new Set([...baseline.tables.vocabularies.map(w=>w.word.trim().toLowerCase()),...addition.new_words.map(w=>w.lookup_key)]);
  const actualWords=new Set(initialWords.map(w=>w.word.trim().toLowerCase()));
  assert.equal(requiredWords.size,expectedWords);assert.equal(actualWords.size,initialWords.length);
  assert.ok([...requiredWords].every(w=>actualWords.has(w)),'All original vocabulary must remain present');
  const actualSlugs=new Set(initialTopics.map(t=>t.slug));
  assert.ok(baseline.tables.topics.every(t=>actualSlugs.has(t.slug)));
  assert.ok(['common-english',...Array.from({length:9},(_,i)=>`common-english-${String(i+1).padStart(2,'0')}`)].every(slug=>actualSlugs.has(slug)));
  assert.ok(initialTopics.length>=expectedTopics);
  note(`public catalog contains all ${expectedWords} base words and ${expectedTopics} base topics, plus isolated test fixtures`);
  assert.equal((await page.request.post(`${origin}/api/auth/login`,{data:{username:'x',password:'x'}})).status(),403);
  assert.equal((await page.request.get(`${origin}/api/database`)).status(),404);
  note('BFF rejects missing origin and unlisted backend paths');

  const testUsername=`web_flow_${Date.now()}`;
  await goto('/dang-ky');
  await page.getByLabel('Tên đăng nhập',{exact:true}).fill(testUsername);
  await page.getByLabel('Email',{exact:true}).fill(`${testUsername}@example.com`);
  await page.getByLabel('Mật khẩu',{exact:true}).fill('LensLearnTest123!');
  await page.getByRole('button',{name:'Tạo tài khoản',exact:true}).click();
  await page.waitForURL(origin+'/ho-so');
  await page.getByLabel('Tên hiển thị',{exact:true}).fill('Web Test');
  await page.getByRole('button',{name:'Lưu thay đổi',exact:true}).click();
  await page.getByText('Đã lưu hồ sơ và mục tiêu học tập.',{exact:true}).waitFor();
  await goto('/');
  let session=await read('auth/session');assert.equal(session.username,testUsername);
  note('registration creates a real account and onboarding saves the profile');
  const cookies=await context.cookies();
  assert.equal(cookies.find(c=>c.name==='lenslearn_session')?.httpOnly,true);
  assert.equal(await page.evaluate(()=>document.cookie.includes('lenslearn_session')),false);
  await page.reload({waitUntil:'domcontentloaded'});await page.getByRole('heading',{name:/Chào Web Test/}).waitFor();
  note('login persists on reload; token stays in HttpOnly cookie');

  await goto('/tu-vung');
  await page.getByLabel('Tìm từ vựng',{exact:true}).fill('take care of');
  await page.locator('.word-row').filter({hasText:'take care of'}).waitFor();
  assert.equal(await page.locator('.word-row').count(),1);
  await page.locator('.word-label').click();
  await page.getByRole('dialog').waitFor();
  assert.match(await page.getByRole('dialog').innerText(),/xử lý; chăm sóc/);
  await page.getByRole('button',{name:'Lưu vào bộ sưu tập',exact:true}).click();
  await page.getByRole('button',{name:'Đã có trong bộ sưu tập',exact:true}).waitFor();
  await page.getByRole('button',{name:'Đóng',exact:true}).click();
  await page.getByLabel('Tìm từ vựng',{exact:true}).fill('apple');
  await page.getByRole('button',{name:'Lưu apple',exact:true}).waitFor();
  await page.getByRole('button',{name:'Lưu apple',exact:true}).click();
  await page.getByRole('button',{name:'Bỏ lưu apple',exact:true}).waitFor();
  assert.equal((await read('collections/me')).words.length,2);
  note('English search, multiword meaning modal and saved collection persist');
  await page.getByLabel('Tìm từ vựng',{exact:true}).fill('');
  const topics=await read('topics');const toeic=topics.find(t=>t.slug==='toeic-listening-test-01');
  await page.getByLabel('Lọc chủ đề',{exact:true}).selectOption(String(toeic.topic_id));
  await page.getByText('80 kết quả',{exact:true}).waitFor();
  await page.screenshot({path:'test-results/vocabulary-desktop.png',fullPage:true,animations:'disabled'});
  note('TOEIC Test 01 filters to exactly 80 words');

  await goto('/flashcard');
  await page.getByRole('button',{name:'Lật thẻ xem nghĩa',exact:true}).waitFor();
  const firstWord=await page.locator('.flashcard h2').innerText();
  await page.getByRole('button',{name:'Lật thẻ xem nghĩa',exact:true}).click();
  await page.getByRole('button',{name:'Đã nhớ từ này',exact:true}).click();
  await page.waitForFunction(first=>document.querySelector('.flashcard h2')?.textContent!==first,firstWord);
  await page.getByRole('button',{name:'Lật thẻ xem nghĩa',exact:true}).click();
  await page.getByRole('button',{name:'Cần ôn lại',exact:true}).click();
  await page.getByRole('heading',{name:'Bạn đã hoàn thành bộ thẻ!',exact:true}).waitFor();
  assert.equal((await read('learning/me')).review_count,2);
  note('Flashcards save remembered/review outcomes into real learning progress');

  await goto('/quiz?type=MIXED');
  await page.locator('.quiz-start-row select').selectOption('4');
  await page.getByRole('button',{name:'Bắt đầu Quiz',exact:true}).click();
  await page.locator('.quiz-question').waitFor();
  let stored=await page.evaluate(()=>JSON.parse(localStorage.getItem('lenslearn-quiz-1')||'null'));
  // Determine user-specific storage key, independent of PostgreSQL sequence value.
  stored=await page.evaluate(id=>JSON.parse(localStorage.getItem(`lenslearn-quiz-${id}`)||'null'),session.user_id);
  assert.ok(stored?.attempt_id);
  for(let i=0;i<4;i++){
    const q=await read(`quizzes/${stored.attempt_id}`),question=q.questions[q.answered_count];
    assert.equal(q.answered_count,i);
    if(question.question_type==='FILL_BLANK')await page.getByLabel('Câu trả lời tiếng Anh',{exact:true}).fill(question.word.word);
    else {
      const label=question.question_type==='WORD_TO_IMAGE'?question.word.meanings[0].meaning_vi:question.word.word;
      await page.locator('.answer-option').filter({has:page.getByText(label,{exact:true})}).first().click();
    }
    await page.getByRole('button',{name:'Kiểm tra đáp án',exact:true}).click();
    await page.locator('.quiz-feedback.correct').waitFor();
    if(i===0){await page.reload({waitUntil:'domcontentloaded'});await page.getByText('Câu 2 / 4',{exact:true}).waitFor();}
    else {await page.getByRole('button',{name:i===3?'Xem kết quả':'Câu tiếp theo',exact:true}).click();if(i<3)await page.getByText(`Câu ${i+2} / 4`,{exact:true}).waitFor();}
  }
  await page.getByRole('heading',{name:'Bạn đã hoàn thành thử thách!',exact:true}).waitFor();
  const q=await read(`quizzes/${stored.attempt_id}`);assert.equal(q.completed,true);assert.equal(q.correct_answers,4);
  assert.equal((await read('learning/me')).review_count,6);
  note('4-mode Quiz is graded by server, resumes after reload, and completes exactly once');

  await goto('/ho-so');
  await page.getByLabel('Tên hiển thị',{exact:true}).fill('Web Test Updated');
  await page.getByRole('button',{name:/A2 Nền tảng cơ bản/}).click();
  await page.locator('input[type=number]').fill('15');
  await page.getByRole('button',{name:'Lưu thay đổi',exact:true}).click();
  await page.getByText('Đã lưu hồ sơ và mục tiêu học tập.',{exact:true}).waitFor();
  const profile=await read('users/me');assert.equal(profile.cefr_level,'A2');assert.equal(profile.daily_goal,15);assert.equal(profile.full_name,'Web Test Updated');
  note('profile CEFR and daily goal update the shared account');

  await goto('/tro-choi');
  await page.locator('.game-setup select').first().selectOption('SAVED');
  await page.getByRole('button',{name:'Bắt đầu chơi',exact:true}).click();
  await page.locator('.falling-word').waitFor();
  const firstTarget = await page.locator('.falling-word strong').innerText();
  await page.getByRole('button',{name:/Quay lại chọn chế độ/}).click();
  await page.getByLabel('Nguồn từ',{exact:true}).selectOption('RANDOM');
  assert.equal(await page.locator('.game-arena').count(),0);
  await page.getByRole('button',{name:'Tiếp tục lượt trước',exact:true}).click();
  await page.locator('.game-arena').waitFor();
  const resume = page.getByRole('button',{name:'Tiếp tục chơi',exact:true});
  if (await resume.isVisible()) await resume.click();
  assert.equal(await page.locator('.falling-word strong').innerText(),firstTarget);
  for(let i=0;i<2;i++){
    const word=await page.locator('.falling-word strong').innerText();
    await page.getByLabel('Gõ từ đang rơi',{exact:true}).fill(word);
    if(i===0)await page.waitForFunction(w=>document.querySelector('.falling-word strong')?.textContent!==w,word);
  }
  await page.getByRole('button',{name:'Lưu kết quả màn chơi',exact:true}).click();
  await page.getByRole('heading',{name:'Hoàn thành chặng chơi!',exact:true}).waitFor();
  assert.equal((await read('learning/me')).review_count,8);
  note('typing game scores and writes learning results through the real backend');

  await goto('/quan-tri');await page.getByRole('heading',{name:'Không gian dành cho quản trị viên',exact:true}).waitFor();
  assert.equal((await page.request.get(`${origin}/api/admin/summary`)).status(),403);
  note('regular users are denied admin access by UI and FastAPI');
  await page.getByRole('button',{name:'Đăng xuất',exact:true}).click();
  await page.locator('.topbar').getByRole('link',{name:'Đăng nhập',exact:true}).waitFor();

  await login('web_test_admin');
  await goto('/quan-tri');
  await page.getByLabel('Tìm từ trong quản trị',{exact:true}).fill('book');
  const before=await read('vocabularies');const book=before.find(w=>w.word==='book');
  assert.ok(book.meanings.length>=2);
  await page.getByRole('button',{name:'Chỉnh sửa book',exact:true}).click();
  await page.getByRole('dialog').waitFor();
  assert.equal(await page.getByRole('dialog').locator('textarea').count(),book.meanings.length);
  await page.getByRole('button',{name:'Lưu nội dung từ vựng',exact:true}).click();
  await page.getByRole('dialog').waitFor({state:'hidden'});
  const after=await read(`vocabularies/${book.vocabulary_id}`);
  assert.deepEqual(after.meanings,book.meanings);assert.deepEqual(after.examples,book.examples);
  note('admin edit round-trip preserves every existing PDF meaning and example ID');


  await page.locator('.admin-tabs').getByRole('button',{name:'Người dùng',exact:true}).click();
  await page.getByRole('heading',{name:'Tài khoản trong hệ thống',exact:true}).waitFor();
  assert.ok(await page.locator('tbody tr').count()>=3);
  assert.match(await page.locator('tbody').innerText(),new RegExp(testUsername));
  note('Next.js admin user list shows accounts created through the real registration flow');

  const suffix=String(Date.now());
  const crossWord='qacrossplatform'+suffix.slice(-8).split('').map(c=>String.fromCharCode(97+Number(c))).join('');
  const crossTopicName=`QA cross-platform ${suffix}`,crossTopicSlug=`qa-cross-platform-${suffix}`;
  const emptyName=`QA empty ${suffix}`,emptySlug=`qa-empty-${suffix}`;
  await page.locator('.admin-tabs').getByRole('button',{name:'Chủ đề',exact:true}).click();
  await page.getByRole('button',{name:'Thêm chủ đề',exact:true}).click();
  await page.getByLabel('Tên chủ đề',{exact:true}).fill(emptyName);
  await page.getByLabel(/^Mã chủ đề/).fill(emptySlug);
  await page.getByRole('button',{name:'Lưu chủ đề',exact:true}).click();
  await page.getByRole('dialog').waitFor({state:'hidden'});
  await page.getByRole('button',{name:`Sửa chủ đề ${emptyName}`,exact:true}).click();
  await page.getByLabel('Tên chủ đề',{exact:true}).fill(emptyName+' edited');
  await page.getByRole('button',{name:'Lưu chủ đề',exact:true}).click();
  await page.getByRole('dialog').waitFor({state:'hidden'});
  page.once('dialog',dialog=>dialog.accept());
  await page.getByRole('button',{name:`Xóa chủ đề ${emptyName} edited`,exact:true}).click();
  await page.getByRole('button',{name:`Xóa chủ đề ${emptyName} edited`,exact:true}).waitFor({state:'hidden'});
  assert.ok(!(await read('topics')).some(t=>t.slug===emptySlug));
  note('Next.js admin creates, edits and deletes an empty topic through real PostgreSQL');

  await page.getByRole('button',{name:'Thêm chủ đề',exact:true}).click();
  await page.getByLabel('Tên chủ đề',{exact:true}).fill(crossTopicName);
  await page.getByLabel(/^Mã chủ đề/).fill(crossTopicSlug);
  await page.getByRole('button',{name:'Lưu chủ đề',exact:true}).click();
  await page.getByRole('dialog').waitFor({state:'hidden'});
  const sharedTopic=(await read('topics')).find(t=>t.slug===crossTopicSlug);assert.ok(sharedTopic);
  await page.locator('.admin-tabs').getByRole('button',{name:'Kho từ vựng',exact:true}).click();
  await page.getByRole('button',{name:'Thêm từ mới',exact:true}).click();
  await page.getByLabel('Từ tiếng Anh',{exact:true}).fill(crossWord);
  await page.getByLabel('Phiên âm IPA',{exact:true}).fill('/test/');
  await page.getByLabel('Nghĩa 1',{exact:true}).fill('(n.) từ kiểm thử đồng bộ');
  await page.getByRole('button',{name:'Thêm nghĩa',exact:true}).click();
  await page.getByLabel('Nghĩa 2',{exact:true}).fill('(v.) nghĩa thứ hai cần giữ');
  await page.getByRole('button',{name:'Thêm ví dụ',exact:true}).click();
  await page.getByLabel('Câu tiếng Anh',{exact:true}).fill('This is a cross-platform test.');
  await page.getByLabel('Bản dịch tiếng Việt',{exact:true}).fill('Đây là kiểm thử đồng bộ nền tảng.');
  await page.getByRole('dialog').getByRole('checkbox',{name:new RegExp(crossTopicName)}).check();
  await page.getByRole('button',{name:'Lưu nội dung từ vựng',exact:true}).click();
  await page.getByRole('dialog').waitFor({state:'hidden'});
  const createdWord=(await read('vocabularies')).find(w=>w.word===crossWord);assert.ok(createdWord);
  assert.equal(createdWord.meanings.length,2);assert.equal(createdWord.examples.length,1);
  await page.getByLabel('Tìm từ trong quản trị',{exact:true}).fill(crossWord);
  await page.getByRole('button',{name:`Chỉnh sửa ${crossWord}`,exact:true}).click();
  const checkboxBox=await page.getByRole('dialog').getByRole('checkbox').first().boundingBox();
  assert.ok(checkboxBox&&checkboxBox.width<=24&&checkboxBox.height<=24,'Topic checkboxes must not occupy the whole row');
  await page.getByLabel('Nghĩa 1',{exact:true}).fill('(n.) từ kiểm thử được sửa trên web');
  await page.getByRole('button',{name:'Lưu nội dung từ vựng',exact:true}).click();
  await page.getByRole('dialog').waitFor({state:'hidden'});
  const editedWord=await read(`vocabularies/${createdWord.vocabulary_id}`);
  assert.equal(editedWord.meanings[0].meaning_id,createdWord.meanings[0].meaning_id);
  assert.match(editedWord.meanings[0].meaning_vi,/được sửa trên web/);
  assert.deepEqual(editedWord.meanings[1],createdWord.meanings[1]);assert.deepEqual(editedWord.examples,createdWord.examples);
  const anonymous=await browser.newContext();
  const publicWord=await (await anonymous.request.get(`${origin}/api/vocabularies/${createdWord.vocabulary_id}`)).json();
  assert.deepEqual(publicWord.meanings,editedWord.meanings);await anonymous.close();
  await page.locator('.admin-tabs').getByRole('button',{name:'Chủ đề',exact:true}).click();
  page.once('dialog',dialog=>dialog.accept());
  await page.getByRole('button',{name:`Xóa chủ đề ${crossTopicName}`,exact:true}).click();
  await page.getByRole('alert').filter({hasText:/xóa|trống|từ vựng|Remove|contains vocabulary/i}).waitFor();
  assert.ok((await read('topics')).some(t=>t.topic_id===sharedTopic.topic_id));
  note('Next.js admin word create/edit preserves multiple meanings and examples; learners see edits and nonempty topic deletion is rejected');

  await checkRecognitionHistory();


  await goto('/');await page.screenshot({path:'test-results/home-authenticated.png',fullPage:true,animations:'disabled'});
  await page.setViewportSize({width:390,height:844});
  await goto('/');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.screenshot({path:'test-results/home-mobile.png',fullPage:true,animations:'disabled'});
  await page.getByRole('button',{name:'Mở menu',exact:true}).click();
  await page.getByRole('navigation',{name:'Điều hướng chính'}).getByRole('link',{name:/Kho từ vựng/}).click();
  await page.getByLabel('Tìm từ vựng',{exact:true}).waitFor();
  await page.getByLabel('Tìm từ vựng',{exact:true}).fill('résumé');
  await page.locator('.word-row').filter({hasText:'résumé'}).waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.screenshot({path:'test-results/vocabulary-mobile.png',fullPage:true,animations:'disabled'});
  note('mobile navigation, accented headwords, and layouts fit a 390px screen');

  await goto('/thong-bao');await page.getByRole('heading',{name:'Thông báo của bạn',exact:true}).waitFor();
  await goto('/does-not-exist');await page.getByRole('heading',{name:'Trang này chưa có trong hành trình.',exact:true}).waitFor();
  note('notification empty state and unknown-route 404 are usable');
  }
  assert.deepEqual(errors,[]);
  note('no browser runtime errors across tested flows');
  await fs.writeFile('test-results/browser-check.json',JSON.stringify({status:'passed',checks:passed,isolated_backend:true,browser:'Chrome',desktop:[1440,1080],mobile:[390,844],errors},null,2));
}catch(error){
  await page.screenshot({path:'test-results/failure.png',fullPage:true,animations:'disabled'}).catch(()=>{});
  console.error(error);
  await fs.writeFile('test-results/browser-check.json',JSON.stringify({status:'failed',checks:passed,error:String(error),errors},null,2));
  process.exitCode=1;
}finally{await browser.close();}
