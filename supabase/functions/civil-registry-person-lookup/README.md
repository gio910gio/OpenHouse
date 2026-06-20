# Civil registry person lookup

The function uses the same RS.GE EAPI flow as the local `RS.ge` project:

1. Authenticate with `POST https://eapi.rs.ge/Users/Authenticate`.
2. Look up the personal number with
   `POST https://eapi.rs.ge/Employees/GetEmployeeInfoFromPublic`.
3. Return the `FULLNAME` value split into first and last name.

Configure credentials only as Supabase Edge Function secrets:

```powershell
supabase secrets set EAPI_USER="..." EAPI_PASS="..."
supabase functions deploy civil-registry-person-lookup
```

Do not expose the EAPI username, password, or access token in Vite environment
variables or frontend code.
