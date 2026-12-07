import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRouter, useSearchParams } from 'next/navigation';

import { getDoubanCategories } from '@/lib/douban.client';

import LoginPage from '@/app/login/page';
import HomePage from '@/app/page';
import RegisterPage from '@/app/register/page';

jest.mock('next/navigation', () => ({ useRouter: jest.fn(), useSearchParams: jest.fn() }));
jest.mock('@/lib/version_check', () => ({
  checkForUpdates: async () => 'latest',
  UpdateStatus: { HAS_UPDATE: 'update', NO_UPDATE: 'latest', FETCH_FAILED: 'failed' },
}));
jest.mock('@/components/SiteProvider', () => ({ useSite: () => ({ siteName: '测试影院' }) }));
jest.mock('@/components/ThemeToggle', () => ({ ThemeToggle: () => null }));
jest.mock('@/components/PageLayout', () => ({ __esModule: true, default: ({ children }: { children: React.ReactNode }) => <main>{children}</main> }));
jest.mock('@/components/ScrollableRow', () => ({ __esModule: true, default: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
jest.mock('@/components/VideoCard', () => ({ __esModule: true, default: ({ title }: { title: string }) => <span>{title}</span> }));
jest.mock('@/components/AIChatPanel', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/BannerCarousel', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/ContinueWatching', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/FireworksCanvas', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/HttpWarningDialog', () => ({ __esModule: true, default: () => null }));
jest.mock('@/lib/bangumi.client', () => ({ GetBangumiCalendarData: () => new Promise(() => undefined) }));
jest.mock('@/lib/douban.client', () => ({ getDoubanCategories: jest.fn() }));

const mockRouter = { push: jest.fn(), replace: jest.fn(), prefetch: jest.fn() };
const testWindow = window as Window & { RUNTIME_CONFIG?: Record<string, unknown> };
const realFetch = global.fetch;

beforeEach(() => {
  jest.clearAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  (useRouter as jest.Mock).mockReturnValue(mockRouter);
  (useSearchParams as jest.Mock).mockReturnValue(
    new URLSearchParams({ redirect: '/search?q=example' })
  );
  testWindow.RUNTIME_CONFIG = {
    STORAGE_TYPE: 'd1',
    ENABLE_REGISTRATION: true,
    REQUIRE_REGISTRATION_INVITE_CODE: true,
  };
});

afterEach(() => {
  global.fetch = realFetch;
  delete testWindow.RUNTIME_CONFIG;
});

test('keeps only the remembered username and carries the original page into registration', async () => {
  localStorage.setItem(
    'rememberedCredentials',
    JSON.stringify({ username: 'test-viewer', password: 'fake-legacy-value' })
  );
  render(<LoginPage />);

  expect(await screen.findByDisplayValue('test-viewer')).toBeInTheDocument();
  expect(screen.getByLabelText('密码')).toHaveValue('');
  expect(screen.getByLabelText('记住用户名')).toBeChecked();
  expect(localStorage.getItem('rememberedCredentials')).toBeNull();
  expect(localStorage.getItem('rememberedUsername')).toBe('test-viewer');

  fireEvent.click(screen.getByRole('button', { name: '显示密码' }));
  expect(screen.getByLabelText('密码')).toHaveAttribute('type', 'text');

  fireEvent.click(screen.getByRole('button', { name: '还没有账号？立即注册' }));
  expect(mockRouter.push).toHaveBeenCalledWith('/register?redirect=%2Fsearch%3Fq%3Dexample');
});

test('preserves the destination when going back from invitation registration', async () => {
  (useSearchParams as jest.Mock).mockReturnValue(
    new URLSearchParams({ redirect: '/search?q=example', code: 'TEST-INVITE' })
  );
  render(<RegisterPage />);
  expect(await screen.findByDisplayValue('TEST-INVITE')).toHaveAccessibleName('注册秘钥');
  fireEvent.click(screen.getByRole('button', { name: '已有账号？返回登录' }));
  expect(mockRouter.push).toHaveBeenCalledWith('/login?redirect=%2Fsearch%3Fq%3Dexample');
});

test('shows fast results during another request and lets the failed section recover', async () => {
  const category = getDoubanCategories as jest.Mock;
  let tvCount = 0;
  category.mockImplementation(({ kind, category: name }) => {
    if (kind === 'movie') {
      return Promise.resolve({ code: 200, list: [{ id: '1', title: '本地测试电影' }] });
    }
    if (name === 'tv') {
      tvCount++;
      return tvCount === 1
        ? Promise.reject(new Error('local fixture failure'))
        : Promise.resolve({ code: 200, list: [{ id: '2', title: '重试后的测试剧集' }] });
    }
    return new Promise(() => undefined);
  });
  global.fetch = jest.fn(() => new Promise(() => undefined));
  localStorage.setItem(
    'homepage_variety',
    JSON.stringify({ data: [{ id: '3', title: '缓存中的测试综艺' }], timestamp: 1 })
  );
  render(<HomePage />);

  expect(await screen.findByText('本地测试电影')).toBeInTheDocument();
  expect(screen.getByText('缓存中的测试综艺')).toBeInTheDocument();
  const tvSection = screen.getByRole('heading', { name: '热门剧集' }).closest('section');
  if (!(tvSection instanceof HTMLElement)) throw new Error('缺少热门剧集栏目');
  expect(await within(tvSection).findByText('暂时无法加载推荐')).toBeInTheDocument();
  fireEvent.click(within(tvSection).getByRole('button', { name: '重试' }));
  await waitFor(() => expect(within(tvSection).getByText('重试后的测试剧集')).toBeInTheDocument());
  expect(category.mock.calls.filter(([request]) => request.kind === 'movie')).toHaveLength(1);
});
