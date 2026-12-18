import { supabase } from './supabase.js';
import { esc, getPick, forClass } from './util.js';

const pick = getPick() ?? { grade: 2, cls: 7 };
document.querySelector('#pick-label').textContent = `${pick.grade}학년 ${pick.cls}반 기준`;

// 우리 반에 보이는 공지 전부 (중요한 것 먼저, 그다음 최신순, 사진 위치까지)
const { data } = await forClass(
  supabase.from('posts').select('*, post_photos(path)').eq('kind', 'notice')
    .order('important', { ascending: false })
    .order('created_at', { ascending: false }),
  pick.grade, pick.cls);
const notices = data ?? [];

// 사진 주소 만들기
const photoUrl = (path) => supabase.storage.from('photos').getPublicUrl(path).data.publicUrl;

// 공지 사진 (누르면 크게 보기)
const photos = (n) => (n.post_photos ?? []).map((ph, i) => `
      <a href="${esc(photoUrl(ph.path))}" target="_blank" rel="noopener" style="display:block;margin-top:12px">
        <img src="${esc(photoUrl(ph.path))}" alt="${esc(n.title)} 사진 ${i + 1}" style="display:block;max-width:100%;height:auto;border-radius:12px">
      </a>`).join('');

// 누구에게 보내는 공지인지
const target = (n) => n.grade == null ? '학교 전체'
  : n.class_no == null ? `${n.grade}학년 전체` : `${n.grade}학년 ${n.class_no}반`;

function render(filter) {
  const list = notices.filter((n) =>
    filter === 'all' || (filter === 'school' ? n.grade == null : n.grade != null));
  document.querySelector('#notice-full').innerHTML = list.map((n, i) => `
    <details ${i === 0 ? 'open' : ''}>
      <summary>
        ${n.important ? '<span class="badge">중요</span>' : ''}
        <strong>${esc(n.title)}</strong>
        <small>${target(n)} · ${n.created_at.slice(0, 10).replaceAll('-', '.')}</small>
      </summary>
      <p>${esc(n.body) || '내용 없음'}</p>
      ${photos(n)}
    </details>`).join('') || '<p>공지가 없어요.</p>';
}

// 전체 / 학교 전체 / 우리 반 버튼
document.querySelector('#filters').addEventListener('click', (e) => {
  const b = e.target.closest('[data-f]');
  if (!b) return;
  document.querySelectorAll('#filters button').forEach((x) => x.setAttribute('aria-pressed', x === b));
  render(b.dataset.f);
});
render('all');
