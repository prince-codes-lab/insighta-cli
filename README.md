# Insighta CLI

Command-line interface for the Insighta Labs+ demographic intelligence platform.

---

## Installation

```bash
# Clone and install globally
git clone https://github.com/your-org/insighta-cli
cd insighta-cli
npm install
npm link        # makes `insighta` available system-wide
```

After linking, `insighta` works from any directory.

---

## Configuration

By default the CLI points to the live backend. To override:

```bash
export INSIGHTA_API_URL=http://localhost:3000
```

Credentials are stored at `~/.insighta/credentials.json` (created automatically on login, mode 0600).

---

## Commands

### Authentication

```bash
insighta login          # Opens browser → GitHub OAuth → saves tokens locally
insighta logout         # Revokes tokens server-side + clears local credentials
insighta whoami         # Displays your account info and role
```

### Profiles

```bash
# List with optional filters
insighta profiles list
insighta profiles list --gender male
insighta profiles list --country NG --age-group adult
insighta profiles list --min-age 25 --max-age 40
insighta profiles list --sort-by age --order desc
insighta profiles list --page 2 --limit 20

# Get a single profile by ID
insighta profiles get <uuid>

# Natural language search
insighta profiles search "young males from nigeria"
insighta profiles search "senior women in ghana"

# Create a profile (admin only)
insighta profiles create --name "Harriet Tubman"

# Export to CSV (saves to current directory)
insighta profiles export
insighta profiles export --gender male --country NG
```

---

## Token Handling

- Access token expires in **3 minutes**, refresh token in **5 minutes**
- On any 401 response, the CLI automatically calls `POST /auth/refresh`
- If refresh also fails (expired or revoked), credentials are cleared and you are prompted to run `insighta login` again
- Tokens are stored with file mode `0600` (readable only by you)

---

## Error Handling

All errors print a clear message in red with `✖ Error:` prefix. The CLI exits with code `1` on failure so it can be used safely in scripts.
