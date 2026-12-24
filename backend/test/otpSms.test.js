const test = require('node:test');
const assert = require('node:assert/strict');
const { otpHash, generateOtp } = require('../src/services/otpSms');

test('OTP hashes are deterministic and do not expose plaintext', () => {
  assert.equal(otpHash('123456'), otpHash('123456'));
  assert.notEqual(otpHash('123456'), '123456');
});

test('development OTP uses configured value', () => {
  process.env.NODE_ENV = 'development';
  process.env.OTP_DEV_ALWAYS = '123456';
  assert.equal(generateOtp(), '123456');
});
