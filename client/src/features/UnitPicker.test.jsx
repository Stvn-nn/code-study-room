import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, test, vi } from 'vitest';
import { catalog } from '../../../tests/fixtures/views.js';
import UnitPicker from './UnitPicker.jsx';

const value = { unitId: 'u4', level: 'Foundation', language: 'Python' };

function Setup({ onChange }) {
  const [current, setCurrent] = useState(value);
  return <UnitPicker catalog={catalog()} value={current} onChange={(next) => { onChange(next); setCurrent(next); }} />;
}

describe('UnitPicker', () => {
  test('offers the four named combo boxes and describes the selected unit', () => {
    render(<UnitPicker catalog={catalog()} value={value} onChange={() => {}} />);
    expect(screen.getByRole('combobox', { name: 'Course' })).toHaveValue('Programming Fundamentals');
    expect(screen.getByRole('combobox', { name: 'Unit' })).toHaveValue('u4');
    expect(screen.getByRole('combobox', { name: 'Unit' })).toHaveAccessibleDescription('Loops concept.');
    expect(screen.getByRole('combobox', { name: 'Starting level' })).toHaveValue('Foundation');
    expect(screen.getByRole('combobox', { name: 'Language' })).toHaveValue('Python');
  });

  test('shows a loading state until the catalog arrives', () => {
    render(<UnitPicker catalog={null} value={{ ...value, unitId: null }} onChange={() => {}} />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading units');
    for (const box of screen.getAllByRole('combobox')) expect(box).toBeDisabled();
  });

  test('sends the whole next value when level or language changes', async () => {
    const onChange = vi.fn();
    render(<Setup onChange={onChange} />);
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Starting level' }), 'Challenge');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Language' }), 'Java');
    expect(onChange).toHaveBeenLastCalledWith({ unitId: 'u4', level: 'Challenge', language: 'Java' });
  });

  test('in a setup form a new course selects its first unit so the fields agree', async () => {
    const onChange = vi.fn();
    render(<Setup onChange={onChange} />);
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Course' }), 'Algorithms');
    expect(onChange).toHaveBeenLastCalledWith({ ...value, unitId: 'u29' });
    expect(screen.getByRole('combobox', { name: 'Unit' })).toHaveValue('u29');
  });

  test('with only the unit field, picking a course changes nothing until a unit is chosen', async () => {
    const onChange = vi.fn();
    render(<UnitPicker catalog={catalog()} value={value} onChange={onChange} fields={['unit']} />);
    expect(screen.queryByRole('combobox', { name: 'Starting level' })).toBeNull();
    expect(screen.queryByRole('combobox', { name: 'Language' })).toBeNull();
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Course' }), 'Data Structures');
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole('combobox', { name: 'Unit' })).toHaveValue('');
    expect(screen.getByText(/Current unit: Loops/)).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Unit' }), 'u17');
    expect(onChange).toHaveBeenCalledExactlyOnceWith({ ...value, unitId: 'u17' });
  });

  test('follows the live unit when it changes underneath', async () => {
    const props = { catalog: catalog(), onChange: () => {}, fields: ['unit'] };
    const { rerender } = render(<UnitPicker {...props} value={value} />);
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Course' }), 'Data Structures');
    rerender(<UnitPicker {...props} value={{ ...value, unitId: 'u29' }} />);
    expect(screen.getByRole('combobox', { name: 'Course' })).toHaveValue('Algorithms');
    expect(screen.getByRole('combobox', { name: 'Unit' })).toHaveValue('u29');
  });

  test('two pickers on one page keep separate labels and ids', () => {
    render(
      <>
        <UnitPicker catalog={catalog()} value={value} onChange={() => {}} />
        <UnitPicker catalog={catalog()} value={value} onChange={() => {}} fields={['unit']} />
      </>,
    );
    const boxes = screen.getAllByRole('combobox', { name: 'Unit' });
    expect(boxes).toHaveLength(2);
    expect(boxes[0].id).not.toBe(boxes[1].id);
    const ids = screen.getAllByRole('combobox').map((box) => box.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  test('can be disabled while the connection is down', () => {
    render(<UnitPicker catalog={catalog()} value={value} onChange={() => {}} fields={['unit']} disabled />);
    expect(screen.getByRole('combobox', { name: 'Unit' })).toBeDisabled();
  });
});
