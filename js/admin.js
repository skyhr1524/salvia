import { supabase } from './supabase.js';
import { getMe, logout } from './auth.js';
import { esc, mmdd } from './util.js';

const $ = (sel) => document.querySelector(sel);

// 관리자가 아니면 로그인 화면으로
const me = await getMe();
if (!me) { location.href = 'login.html'; throw new Error('관리자 아님'); }

$('#admin-label').textContent = me.role === 'teacher'
  ? `${me.name} · 선생님`
  : `${me.name} · ${me.grade}학년 ${me.class_no}반 담당`;
$('#logout').addEventListener('click', logout);

// 반 목록 채우기, 반 담당은 자기 반으로 고정
for (let c = 1; c <= 13; c++) $('#cls').insertAdjacentHTML('beforeend', `<option value="${c}">${c}반</option>`);
if (me.role === 'class') {
  $('#grade').value = me.grade;
  $('#cls').value = me.class_no;
  $('#grade').disabled = true;
  $('#cls').disabled = true;
}

// 과목 불러오기 / 추가하기
async function loadSubjects(selected) {
  const { data } = await supabase.from('subjects').select('name').order('sort');
  $('#subject').innerHTML = '<option value="">과목 없음</option>' +
    (data ?? []).map((s) => `<option>${esc(s.name)}</option>`).join('');
  if (selected) $('#subject').value = selected;
}
$('#add-subject').addEventListener('click', async () => {
  const name = $('#new-subject').value.trim();
  if (!name) return;
  const { error } = await supabase.from('subjects').insert({ name });
  if (error?.code === '23505') return alert('이미 있는 과목이에요.');
  if (error) return alert(error.message);
  $('#new-subject').value = '';
  loadSubjects(name);
});
await loadSubjects();

// 게시하기
$('#post-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  const msg = $('#post-msg');
  const files = [...f.photos.files];
  if (files.length > 5) return (msg.textContent = '사진은 5장까지 올릴 수 있어요.');
  if (files.some((x) => x.size > 10 * 1024 * 1024)) return (msg.textContent = '10MB보다 큰 사진이 있어요.');

  const g = $('#grade').value;
  const c = $('#cls').value;
  msg.textContent = '올리는 중…';

  // 1) 글 저장
  const { data: post, error } = await supabase.from('posts').insert({
    kind: f.kind.value,
    grade: g === 'all' ? null : Number(g),
    class_no: g === 'all' || c === 'all' ? null : Number(c),
    subject: f.subject.value || null,
    title: f.title.value.trim(),
    body: f.body.value.trim(),
    due_date: f.due.value,
    important: f.important.checked,
  }).select().single();
  if (error) return (msg.textContent = '저장 실패: ' + error.message);

  // 2) 사진 올리기 + 3) 사진 위치 기록
  for (const file of files) {
    const ext = file.name.split('.').pop().toLowerCase();
    const path = `${post.id}/${crypto.randomUUID()}.${ext}`;
    const up = await supabase.storage.from('photos').upload(path, file, { contentType: file.type });
    if (up.error) { alert(`${file.name} 업로드 실패: ${up.error.message}`); continue; }
          const rec = await supabase.from('post_photos').insert({ post_id: post.id, path });
      if (rec.error) alert(`${file.name} 기록 실패: ${rec.error.message}`);
  }

  msg.textContent = '게시했어요. 학생 화면에 바로 보여요.';
  f.reset();
  if (me.role === 'class') { $('#grade').value = me.grade; $('#cls').value = me.class_no; }
  loadMyPosts();
});

// 올라온 글 관리 + 삭제 (선생님: 전체, 반 담당: 자기 반)
const KIND = { range: '시험범위', task: '수행평가', notice: '공지' };
const target = (p) => p.grade == null ? '학교 전체'
  : p.class_no == null ? `${p.grade}학년 전체` : `${p.grade}-${p.class_no}`;

async function loadMyPosts() {
  let q = supabase.from('posts')
    .select('id, kind, title, due_date, grade, class_no, post_photos(path)')
    .order('created_at', { ascending: false });
  if (me.role === 'class') q = q.eq('grade', me.grade).eq('class_no', me.class_no);
  const { data } = await q;
  const rows = data ?? [];
  $('#my-posts').innerHTML = rows.map((p) =>
    `<li><span>${target(p)} · ${KIND[p.kind]} · ${mmdd(p.due_date)} · ${esc(p.title)}</span><button type="button" class="btn small gray" data-del="${p.id}">삭제</button></li>`
  ).join('') || '<li>올라온 글이 없어요.</li>';
  $('#my-posts').onclick = async (e) => {
    const id = e.target.dataset.del;
    if (!id || !confirm('이 글을 지울까요? 사진도 같이 지워져요.')) return;
    const post = rows.find((p) => String(p.id) === id);
    const paths = post.post_photos.map((ph) => ph.path);
    if (paths.length) await supabase.storage.from('photos').remove(paths);
    const { error } = await supabase.from('posts').delete().eq('id', id);
    if (error) alert('삭제 실패: ' + error.message);
    loadMyPosts();
  };
}
loadMyPosts();

// 들어온 제보 (자물쇠 규칙 덕분에 자기 반 것만 보여요) + 삭제
async function loadReports() {
  const { data, error } = await supabase.from('reports').select('*')
    .order('created_at', { ascending: false }).limit(20);
  if (error) {
    $('#reports').innerHTML = `<li>제보를 불러오지 못했어요: ${esc(error.message)}</li>`;
    return;
  }
  $('#reports').innerHTML = data.map((r) =>
    `<li><span>${r.grade}-${r.class_no} · ${esc(r.kind)} · ${esc(r.body)}</span><button type="button" class="btn small gray" data-remove="${r.id}">삭제</button></li>`
  ).join('') || '<li>아직 제보가 없어요.</li>';
}
$('#reports').addEventListener('click', async (e) => {
  const id = e.target.dataset.remove;
  if (!id || !confirm('이 제보를 완전히 지울까요? 되돌릴 수 없어요.')) return;
  e.target.disabled = true;
  const { data, error } = await supabase.from('reports').delete().eq('id', id).select('id');
  if (error) alert('삭제 실패: ' + error.message);
  else if (!data.length) alert('삭제할 권한이 없어요.');
  loadReports();
});
loadReports();

// 선생님만: 입력 담당 신청 승인
if (me.role === 'teacher') {
  $('#approvals').hidden = false;
  async function loadRequests() {
    const { data } = await supabase.from('admin_requests').select('*')
      .eq('status', 'pending').order('created_at');
    $('#request-list').innerHTML = (data ?? []).map((r) =>
      `<li><span>${esc(r.name)} · ${r.grade}학년 ${r.class_no}반</span><button type="button" class="btn small" data-approve="${r.user_id}">승인</button></li>`
    ).join('') || '<li>기다리는 신청이 없어요.</li>';
  }
  $('#request-list').addEventListener('click', async (e) => {
    const id = e.target.dataset.approve;
    if (!id) return;
    const { error } = await supabase.rpc('approve_request', { target: id });
    if (error) alert(error.message);
    loadRequests();
  });
  loadRequests();
}
// 선생님만: 시험 일정 바꾸기
if (me.role === 'teacher') {
  $('#exams').hidden = false;
  const box = 'min-height:40px;padding:0 10px;border:1px solid var(--line);border-radius:10px;font:inherit;';

  // 시험 목록 불러오기 (각 줄에서 바로 고칠 수 있게)
  async function loadExams() {
    const { data } = await supabase.from('exams').select('*').order('start_date');
    $('#exam-list').innerHTML = (data ?? []).map((x) => `
      <li data-id="${x.id}">
        <input class="ex-name" value="${esc(x.name)}" aria-label="시험 이름" style="${box}flex:1 1 160px">
        <input class="ex-start" type="date" value="${x.start_date}" aria-label="첫날" style="${box}">
        <input class="ex-end" type="date" value="${x.end_date}" aria-label="마지막 날" style="${box}">
        <button type="button" class="btn small" data-act="save">저장</button>
        <button type="button" class="btn small gray" data-act="del">삭제</button>
      </li>`).join('') || '<li>등록된 시험이 없어요.</li>';
  }

  // 저장 / 삭제 버튼
  $('#exam-list').addEventListener('click', async (e) => {
    const act = e.target.dataset.act;
    if (!act) return;
    const li = e.target.closest('li');
    const id = li.dataset.id;

    if (act === 'del') {
      if (!confirm('이 시험을 지울까요?')) return;
      const { error } = await supabase.from('exams').delete().eq('id', id);
      if (error) alert('삭제 실패: ' + error.message);
    } else {
      const name = li.querySelector('.ex-name').value.trim();
      const start = li.querySelector('.ex-start').value;
      const end = li.querySelector('.ex-end').value;
      if (!name || !start || !end) return alert('이름과 날짜를 모두 채워 주세요.');
      if (end < start) return alert('마지막 날이 첫날보다 빨라요.');
      const { error } = await supabase.from('exams')
        .update({ name, start_date: start, end_date: end }).eq('id', id);
      alert(error ? '저장 실패: ' + error.message : '저장했어요.');
    }
    loadExams();
  });

  // 새 시험 추가
  $('#exam-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = $('#ex-name').value.trim();
    const start = $('#ex-start').value;
    const end = $('#ex-end').value;
    if (end < start) return ($('#exam-msg').textContent = '마지막 날이 첫날보다 빨라요.');
    const { error } = await supabase.from('exams').insert({ name, start_date: start, end_date: end });
    $('#exam-msg').textContent = error ? '추가 실패: ' + error.message : '추가했어요.';
    if (!error) { e.target.reset(); loadExams(); }
  });

  loadExams();
}
