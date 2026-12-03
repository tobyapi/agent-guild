use std::io::{self, BufReader};

fn main() -> io::Result<()> {
    agent_isolation::serve(BufReader::new(io::stdin().lock()), io::stdout().lock())
}
