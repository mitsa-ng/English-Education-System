import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it } from 'vitest';
import { WelcomeGuide } from './WelcomeGuide';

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
