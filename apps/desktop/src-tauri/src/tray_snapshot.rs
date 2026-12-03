use std::{env, io};
use winreg::{
    enums::{HKEY_CURRENT_USER, KEY_QUERY_VALUE, KEY_SET_VALUE, REG_BINARY},
    RegKey, RegValue,
};

// Explorer can retain the original PNG for an executable across in-place upgrades.
// Use the same artwork as the running tray, preserving promotion and other preferences.
pub fn refresh() -> io::Result<()> {
    let executable = env::current_exe()?;
    let snapshots = match RegKey::predef(HKEY_CURRENT_USER)
        .open_subkey(r"Control Panel\NotifyIconSettings")
    {
        Ok(key) => key,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(()),
        Err(error) => return Err(error),
    };
    let icon = RegValue {
        vtype: REG_BINARY,
        bytes: include_bytes!("../icons/32x32.png").to_vec(),
    };
    for name in snapshots.enum_keys() {
        let name = name?;
        let Ok(entry) = snapshots.open_subkey_with_flags(&name, KEY_QUERY_VALUE) else {
            continue;
        };
        let Ok(path) = entry.get_value::<String, _>("ExecutablePath") else {
            continue;
        };
        if path.eq_ignore_ascii_case(&executable.to_string_lossy()) {
            snapshots.open_subkey_with_flags(name, KEY_SET_VALUE)?
                .set_raw_value("IconSnapshot", &icon)?;
        }
    }
    Ok(())
}
