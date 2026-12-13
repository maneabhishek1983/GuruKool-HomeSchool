/**
 * @jest-environment node
 */
import { POST } from '../route';

describe('POST /api/contact-admin (retired)', () => {
  it('returns 410 with the contact email and logs nothing', async () => {
    const log = jest.spyOn(console, 'log').mockImplementation(() => {});
    const res = await POST();
    expect(res.status).toBe(410);
    const body = await res.json();
    expect(body.contact).toBe('info@softsyncos.com');
    expect(log).not.toHaveBeenCalled();
    log.mockRestore();
  });
});
