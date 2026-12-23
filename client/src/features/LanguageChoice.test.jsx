import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';
import { LANGUAGES } from '@codestudy/shared';
import LanguageChoice from './LanguageChoice.jsx';

const LUA = { name: 'sort.lua', language: 'Lua' };
function show(props = {}) {
  const calls = { onChoose: vi.fn(), onClose: vi.fn() };
  render(<LanguageChoice files={[LUA]} {...calls} {...props} />);
  return calls;
}

test('is closed while there is nothing to ask', () => {
  show({ files: [] });
  expect(screen.queryByRole('dialog')).toBeNull();
});

test('names the file and its language, and offers every language people can type in', () => {
  show({ initial: 'Java' });
  expect(screen.getByRole('dialog', { name: 'Choose a language' })).toHaveTextContent('sort.lua is written in Lua, which people cannot type here. Which language should they answer this question in?');
  expect(screen.getAllByRole('radio').map((r) => r.value)).toEqual(LANGUAGES);
  for (const name of LANGUAGES) expect(screen.getByRole('radio', { name })).toBeInTheDocument();
  expect(screen.getByRole('radio', { name: 'Java' })).toBeChecked();
  expect(screen.getByText(/The code in the file is not translated/)).toBeInTheDocument();
});

test('the button says what it will use, and the keyboard is enough', async () => {
  const { onChoose, onClose } = show();
  const user = userEvent.setup();
  expect(screen.getByRole('button', { name: 'Use Python' })).toBeInTheDocument();
  screen.getByRole('radio', { name: 'Python' }).focus();
  await user.keyboard('{ArrowDown}');
  expect(screen.getByRole('radio', { name: 'JavaScript' })).toBeChecked();
  await user.click(screen.getByRole('radio', { name: 'Rust' }));
  await user.click(screen.getByRole('button', { name: 'Use Rust' }));
  expect(onChoose.mock.calls).toEqual([['Rust']]);
  expect(onClose).not.toHaveBeenCalled();
});

test('several files are asked about once, each language named once', async () => {
  const { onChoose, onClose } = show({ files: [LUA, { name: 'b.lua', language: 'Lua' }, { name: 'c.r', language: 'R' }] });
  expect(screen.getByRole('dialog')).toHaveTextContent('sort.lua, b.lua, and c.r are written in Lua and R, which people cannot type here. Which language should they answer these questions in?');
  await userEvent.click(screen.getByRole('button', { name: 'Leave them out' }));
  expect(onClose).toHaveBeenCalledOnce();
  expect(onChoose).not.toHaveBeenCalled();
});
