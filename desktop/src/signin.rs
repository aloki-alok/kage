use std::io::{BufRead, BufReader, Read};
use std::path::Path;
use std::process::{Command, Stdio};
use tauri::Url;

use crate::{entry_in, kage_root, quoted};

pub struct Failure {
    pub reason: String,
    pub details: String,
    pub choose: bool,
}

impl From<String> for Failure {
    fn from(reason: String) -> Self {
        Failure { reason, details: "\"\"".into(), choose: false }
    }
}

enum Said<'a> {
    Step(&'a str),
    Details(&'a str),
    Choose,
    Link(&'a str),
}

fn said(line: &str) -> Said<'_> {
    if let Some(step) = line.strip_prefix("step ") {
        Said::Step(step)
    } else if let Some(details) = line.strip_prefix("details ") {
        Said::Details(details)
    } else if line == "choose" {
        Said::Choose
    } else {
        Said::Link(line)
    }
}

pub fn signed_in_url(resources: &Path, chosen: bool, on_step: impl Fn(&str)) -> Result<Url, Failure> {
    let broken = |e: std::io::Error| Failure::from(format!("Kage could not run its own Node: {e}. Download Kage again."));
    let mut child = Command::new(resources.join("node/bin/node"))
        .arg(entry_in(&kage_root(resources), resources))
        .arg("url")
        .args(chosen.then_some("--use-this-app"))
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(broken)?;
    let mut errors = child.stderr.take();
    let complaint = std::thread::spawn(move || {
        let mut text = String::new();
        if let Some(pipe) = errors.as_mut() {
            let _ = pipe.read_to_string(&mut text);
        }
        text
    });
    let (mut link, mut details, mut choose) = (String::new(), quoted(""), false);
    if let Some(pipe) = child.stdout.take() {
        for line in BufReader::new(pipe).lines().map_while(Result::ok) {
            match said(&line) {
                Said::Step(step) => on_step(step),
                Said::Details(json) => details = json.to_string(),
                Said::Choose => choose = true,
                Said::Link(text) if !text.trim().is_empty() => link = text.trim().to_string(),
                Said::Link(_) => {}
            }
        }
    }
    let status = child.wait().map_err(broken)?;
    let reason = complaint.join().unwrap_or_default();
    if !status.success() {
        return Err(Failure { reason: reason.trim().to_string(), details, choose });
    }
    let url = Url::parse(&link).map_err(|_| Failure::from("Kage answered with a link it could not read. Press Try again.".to_string()))?;
    if url.scheme() == "http" && url.host_str() == Some("127.0.0.1") {
        Ok(url)
    } else {
        Err(Failure::from("Kage answered with a link outside this Mac. Press Try again.".to_string()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_line_from_kage_is_a_step_the_details_the_choice_or_the_link() {
        assert!(matches!(said("step Starting Kage"), Said::Step("Starting Kage")));
        assert!(matches!(said("details \"x\""), Said::Details("\"x\"")));
        assert!(matches!(said("choose"), Said::Choose));
        assert!(matches!(said("http://127.0.0.1:1/"), Said::Link(_)));
    }
}
