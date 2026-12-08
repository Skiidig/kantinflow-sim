// Error yang sengaja dikembalikan ke klien sebagai respons JSON.
export class ApiError extends Error {
  constructor(status, code, fields, headers) {
    super(code);
    this.status = status;
    this.code = code;
    this.fields = fields;
    this.headers = headers;
  }
}
