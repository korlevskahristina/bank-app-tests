import type { APIRequestContext } from '@playwright/test';

export interface TransferRequest {
  fromAccount: string;
  toAccount: string;
  amount: number;
  description?: string;
}

/** API client for Demo Bank. Pass a token to act as a logged-in customer. */
export class BankClient {
  constructor(
    private readonly request: APIRequestContext,
    private readonly token?: string,
  ) {}

  as(token: string | undefined) {
    return new BankClient(this.request, token);
  }

  private get headers(): Record<string, string> {
    return this.token ? { Authorization: `Bearer ${this.token}` } : {};
  }

  login(username: unknown, password: unknown) {
    return this.request.post('/api/login', { data: { username, password } });
  }

  me() {
    return this.request.get('/api/me', { headers: this.headers });
  }

  accounts() {
    return this.request.get('/api/accounts', { headers: this.headers });
  }

  account(id: string) {
    return this.request.get(`/api/accounts/${id}`, { headers: this.headers });
  }

  transactions(id: string, query: Record<string, string | number> = {}) {
    return this.request.get(`/api/accounts/${id}/transactions`, { headers: this.headers, params: query });
  }

  transfer(data: TransferRequest | Record<string, unknown>) {
    return this.request.post('/api/transfers', { headers: this.headers, data });
  }

  async balance(id: string): Promise<number> {
    return (await (await this.account(id)).json()).balance;
  }
}
