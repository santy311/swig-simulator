//! Stands in for `solana-svm-measure`. A WebAssembly module has no system clock, and nothing here
//! shows how long the runtime took, so every measurement is zero.

pub mod measure {
    pub struct Measure;

    impl Measure {
        pub fn start(_name: &'static str) -> Self {
            Self
        }

        pub fn stop(&mut self) {}

        pub fn as_us(&self) -> u64 {
            0
        }

        pub fn end_as_us(self) -> u64 {
            0
        }

        pub fn end_as_ns(self) -> u64 {
            0
        }
    }
}

#[macro_export]
macro_rules! measure_us {
    ($expression:expr) => {
        ($expression, 0u64)
    };
}

#[macro_export]
macro_rules! measure_time {
    ($expression:expr, $name:tt $(,)?) => {
        ($expression, $crate::measure::Measure::start($name))
    };
    ($expression:expr) => {
        $crate::measure_time!($expression, "")
    };
}

#[macro_export]
macro_rules! meas_dur {
    ($expression:expr) => {
        ($expression, std::time::Duration::ZERO)
    };
}
