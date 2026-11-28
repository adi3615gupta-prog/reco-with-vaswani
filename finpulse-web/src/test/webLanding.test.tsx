import { describe, it, expect, vi, beforeAll } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { WebLanding } from '@/components/WebLanding';

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
});

describe('WebLanding', () => {
  it('shows both audience paths and never says "CA services"', () => {
    const { container } = render(<WebLanding onEnter={() => {}} />);
    expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /Explore Services/i }).length).toBeGreaterThan(0);
    expect(container.textContent).not.toMatch(/CA services|CA firm|Chartered Accountancy/i);
  });

  it('opens the web tools', () => {
    const onEnter = vi.fn();
    render(<WebLanding onEnter={onEnter} />);
    fireEvent.click(screen.getAllByRole('button', { name: /Open Web Tools/i })[0]);
    expect(onEnter).toHaveBeenCalled();
  });

  it('Enquire pre-selects the service in the contact form', () => {
    render(<WebLanding onEnter={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Enquire about Udyam Registration' }));
    expect((screen.getByLabelText('Service') as HTMLSelectElement).value).toBe('Udyam Registration');
  });

  it('validates the phone number before sending', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    render(<WebLanding onEnter={() => {}} />);
    fireEvent.change(screen.getByLabelText(/Full name/), { target: { value: 'Test User' } });
    fireEvent.change(screen.getByLabelText(/Phone/), { target: { value: '12' } });
    fireEvent.click(screen.getByRole('button', { name: /Send enquiry/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/valid phone/i);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('GST estimate: 1000 at 18% gives GST 180 and total 1180', () => {
    render(<WebLanding onEnter={() => {}} />);
    fireEvent.change(screen.getByLabelText(/Amount/), { target: { value: '1000' } });
    expect(screen.getByText(/GST:/)).toHaveTextContent('GST: ₹180 · Total: ₹1,180');
  });

  it('shows the clients and testimonials sections with blank frames', () => {
    render(<WebLanding onEnter={() => {}} />);
    expect(screen.getByRole('heading', { name: 'Our clients' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /What our clients say/i })).toBeInTheDocument();
  });
});
