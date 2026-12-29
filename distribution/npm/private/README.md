# {name}

Hosanna compiler {version} is proprietary and closed source, distributed as a pkg executable under the Hosanna Compiler Binary License. No license key is required.

Install the launcher, which selects the executable for your host.

```sh
npm install --save-dev --save-exact @tantawowa/hsc@{version}
npx hsc --help
```

Supports macOS and Linux with glibc, on x64 and arm64. Keep npm optional dependencies enabled.

Updates use npm and your project lockfile. The executable does not download updates or contact a license service. See LICENSE and THIRD_PARTY_NOTICES.txt.

The runtime and generated Hosanna fragments retain the terms in LICENSE-0BSD.
The [source revision]({sourceUrl}) has separate terms in source-licenses. Repository access is required to view this revision.
