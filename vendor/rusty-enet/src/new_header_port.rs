// Local fix for the inclusive u16 port range used by the new ENet header.
// Preserve the original low-16-bit random sample and widen only arithmetic.
pub(crate) fn new_header_random_port(random: u16, port: u16) -> u16 {
    (u32::from(random) % (u32::from(port) + 1)) as u16
}

#[cfg(test)]
mod tests {
    use super::new_header_random_port;

    #[test]
    fn maximum_port_accepts_every_u16_random_sample() {
        for random in 0..=u16::MAX {
            assert_eq!(new_header_random_port(random, u16::MAX), random);
        }
    }

    #[test]
    fn all_other_ports_preserve_the_original_wire_algorithm() {
        for port in 0..u16::MAX {
            for random in [0, 1, 127, 32767, 32768, 65534, 65535] {
                assert_eq!(new_header_random_port(random, port), random % (port + 1));
            }
        }
    }
}
