//! Six-digit pairing PIN for pairing on the local network without scanning the QR code.
//!
//! The host shows the PIN while "Add device" is open; a device that discovered the host types it to
//! receive the same bootstrap payload the QR code carries. The PIN is derived from the session's
//! secret pairing code, so it needs no storage and dies with the session.
//!
//! The PIN never crosses the network. Both sides run SRP-6a with it (`pairing_crypto`) and confirm
//! the key over a transcript that includes the host certificate fingerprint the device pinned: a
//! relay with another certificate fails the confirmation, and each run tests one guess at most.
//! Failed confirmations are rate limited, and a burst of them expires the open sessions so the host
//! shows a new PIN. See `docs/sync/pairing-protocol.md`.

use std::collections::VecDeque;
use std::sync::Mutex;

use sha2::{Digest, Sha256};

use super::pairing_crypto::PinPakeKeys;

pub const PIN_LENGTH: usize = 6;
/// Failed resolutions allowed inside [`FAILURE_WINDOW_MS`] before PIN pairing locks.
pub const MAX_FAILURES: usize = 8;
pub const FAILURE_WINDOW_MS: i64 = 60_000;

/// Six decimal digits derived from the session's secret pairing code.
pub fn pairing_pin(pairing_code: &str) -> String {
    let digest = Sha256::digest(pairing_code.trim().as_bytes());
    let value = u32::from_be_bytes([digest[0], digest[1], digest[2], digest[3]]) % 1_000_000;
    format!("{value:06}")
}

/// Accepts only a complete PIN; separators people type or paste (spaces, dashes) are ignored.
pub fn normalize_pin(raw: &str) -> Option<String> {
    let digits: String = raw
        .chars()
        .filter(|c| !c.is_whitespace() && *c != '-')
        .collect();
    (digits.len() == PIN_LENGTH && digits.chars().all(|c| c.is_ascii_digit())).then_some(digits)
}

#[derive(Debug, Default)]
pub struct PinAttemptLimiter {
    failures: VecDeque<i64>,
}

impl PinAttemptLimiter {
    fn prune(&mut self, now_ms: i64) {
        while self
            .failures
            .front()
            .is_some_and(|at| now_ms - *at >= FAILURE_WINDOW_MS)
        {
            self.failures.pop_front();
        }
    }

    pub fn is_locked(&mut self, now_ms: i64) -> bool {
        self.prune(now_ms);
        self.failures.len() >= MAX_FAILURES
    }

    /// Records a failed guess and reports whether this failure reached the lock threshold.
    pub fn record_failure(&mut self, now_ms: i64) -> bool {
        self.prune(now_ms);
        self.failures.push_back(now_ms);
        self.failures.len() == MAX_FAILURES
    }
}

/// Process-wide limiter: guesses are rate limited per host, not per client, since any LAN peer can try.
pub static PIN_ATTEMPTS: Mutex<PinAttemptLimiter> = Mutex::new(PinAttemptLimiter {
    failures: VecDeque::new(),
});

/// How long the host waits for the client's proof after answering its start.
pub const PAKE_ATTEMPT_TTL_MS: i64 = 60_000;
/// Started runs kept at once; the oldest is dropped first, so a flood only costs pending runs.
pub const MAX_PAKE_ATTEMPTS: usize = 32;

/// One started PIN run, waiting for the client's proof. Single use.
pub struct PakeAttempt {
    pub session_id: String,
    pub keys: PinPakeKeys,
    pub expires_at_ms: i64,
}

#[derive(Default)]
pub struct PakeAttemptRegistry {
    attempts: VecDeque<(String, PakeAttempt)>,
}

impl PakeAttemptRegistry {
    fn prune(&mut self, now_ms: i64) {
        self.attempts
            .retain(|(_, attempt)| attempt.expires_at_ms > now_ms);
    }

    pub fn insert(&mut self, pake_id: String, attempt: PakeAttempt, now_ms: i64) {
        self.prune(now_ms);
        while self.attempts.len() >= MAX_PAKE_ATTEMPTS {
            self.attempts.pop_front();
        }
        self.attempts.push_back((pake_id, attempt));
    }

    /// Removes and returns the run, so a proof is checked once whatever its outcome.
    pub fn take(&mut self, pake_id: &str, now_ms: i64) -> Option<PakeAttempt> {
        self.prune(now_ms);
        let index = self.attempts.iter().position(|(id, _)| id == pake_id)?;
        self.attempts.remove(index).map(|(_, attempt)| attempt)
    }

    pub fn clear(&mut self) {
        self.attempts.clear();
    }

    pub fn len(&self) -> usize {
        self.attempts.len()
    }
}

pub static PAKE_ATTEMPTS: Mutex<PakeAttemptRegistry> = Mutex::new(PakeAttemptRegistry {
    attempts: VecDeque::new(),
});

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pin_is_six_stable_digits_derived_from_the_secret_code() {
        let pin = pairing_pin("0192A7C4E5F1");
        assert_eq!(pin.len(), PIN_LENGTH);
        assert!(pin.chars().all(|c| c.is_ascii_digit()));
        assert_eq!(pin, pairing_pin(" 0192A7C4E5F1 "));
        assert_ne!(pin, pairing_pin("0192A7C4E5F2"));
    }

    #[test]
    fn normalize_accepts_only_complete_numeric_pins() {
        assert_eq!(normalize_pin("123 456").as_deref(), Some("123456"));
        assert_eq!(normalize_pin("123-456").as_deref(), Some("123456"));
        assert_eq!(normalize_pin("12345"), None);
        assert_eq!(normalize_pin("12345a"), None);
        assert_eq!(normalize_pin("1234567"), None);
    }

    fn attempt(session_id: &str, expires_at_ms: i64) -> PakeAttempt {
        let client = crate::syncd::pairing_crypto::PinPakeClient::new();
        let run = crate::syncd::pairing_crypto::pin_pake_host_start("123456", "ab", &client.a_pub)
            .unwrap();
        PakeAttempt {
            session_id: session_id.to_string(),
            keys: run.keys,
            expires_at_ms,
        }
    }

    #[test]
    fn pake_attempts_are_single_use_expire_and_stay_bounded() {
        let mut registry = PakeAttemptRegistry::default();
        registry.insert("a".into(), attempt("s", 100), 0);
        assert!(registry.take("a", 50).is_some());
        assert!(registry.take("a", 50).is_none());

        registry.insert("b".into(), attempt("s", 100), 0);
        assert!(registry.take("b", 100).is_none());

        for n in 0..MAX_PAKE_ATTEMPTS + 3 {
            registry.insert(format!("id-{n}"), attempt("s", 1_000), 0);
        }
        assert_eq!(registry.len(), MAX_PAKE_ATTEMPTS);
        assert!(registry.take("id-0", 1).is_none());
        assert!(registry
            .take(&format!("id-{}", MAX_PAKE_ATTEMPTS + 2), 1)
            .is_some());
    }

    #[test]
    fn limiter_locks_after_a_burst_and_recovers_after_the_window() {
        let mut limiter = PinAttemptLimiter::default();
        for n in 0..MAX_FAILURES - 1 {
            assert!(!limiter.record_failure(n as i64));
            assert!(!limiter.is_locked(n as i64));
        }
        assert!(limiter.record_failure(10));
        assert!(limiter.is_locked(10));
        assert!(!limiter.is_locked(10 + FAILURE_WINDOW_MS));
    }
}
