import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const auth = vi.hoisted(() => ({ user: { id: 'u1', role: 'TEACHER' } }));
vi.mock('@/context/AuthContext', () => ({ useAuth: () => auth }));

import { ExamGuide, WelcomeGuide } from './WelcomeGuide';

const renderGuide = (role: 'TEACHER' | 'ASSISTANT' | 'STUDENT', id = 'u1') =>
  render(
    <MemoryRouter>
      <WelcomeGuide user={{ id, role }} />
    </MemoryRouter>,
  );

describe('WelcomeGuide', () => {
  beforeEach(() => localStorage.clear());

  it('第一次出現，按「知道了」後同一人不再出現，換人仍會出現', async () => {
    const view = renderGuide('TEACHER');
    await userEvent.click(screen.getByRole('button', { name: '知道了' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    view.unmount();

    const again = renderGuide('TEACHER');
    expect(screen.queryByRole('dialog')).toBeNull();
    again.unmount();

    renderGuide('STUDENT', 'u2');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('點某一步也算看過', async () => {
    const view = renderGuide('STUDENT');
    await userEvent.click(screen.getByRole('link', { name: /看批改結果/ }));
    view.unmount();
    renderGuide('STUDENT');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('各角色只看到自己做得到的步驟', () => {
    const teacher = renderGuide('TEACHER', 't');
    expect(document.querySelector('a[href="/teacher/classes"]')).toBeTruthy();
    teacher.unmount();

    const assistant = renderGuide('ASSISTANT', 'a');
    expect(document.querySelector('a[href="/teacher/classes"]')).toBeNull();
    expect(document.querySelector('a[href="/teacher/grading"]')).toBeTruthy();
    assistant.unmount();

    renderGuide('STUDENT', 's');
    expect(document.querySelector('a[href="/student/assignments"]')).toBeTruthy();
    expect(document.querySelector('a[href^="/teacher"]')).toBeNull();
  });
});

describe('ExamGuide', () => {
  beforeEach(() => localStorage.clear());

  const renderExam = (id: string, role: 'TEACHER' | 'STUDENT') => {
    auth.user = { id, role };
    return render(<ExamGuide />);
  };

  it('首頁引導還沒看完時不自動打開，看完後第一次進來才打開，關掉就不再自動出現', async () => {
    const first = renderExam('t1', 'TEACHER');
    expect(screen.queryByRole('dialog')).toBeNull();
    first.unmount();

    localStorage.setItem('eet_welcome_done:t1', '1');
    const second = renderExam('t1', 'TEACHER');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '知道了' }));
    second.unmount();

    renderExam('t1', 'TEACHER');
    expect(screen.queryByRole('dialog')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: '考試怎麼用' }));
    expect(screen.getByText('在電腦教室考')).toBeInTheDocument();
  });

  it('學生看到作答的步驟，不會看到出卷', async () => {
    renderExam('s1', 'STUDENT');
    await userEvent.click(screen.getByRole('button', { name: '考試怎麼用' }));
    expect(screen.getByText('作答會自動存檔')).toBeInTheDocument();
    expect(screen.queryByText('出卷')).toBeNull();
  });
});
