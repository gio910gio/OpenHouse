# OpenHouse

[![Open in Bolt](https://bolt.new/static/open-in-bolt.svg)](https://bolt.new/~/sb1-6rvvivyc)

## შესვლა და წვდომა

- თანამშრომელი შედის პირადი ნომრით და პაროლით (Supabase Auth). მონაცემებზე უფლებას როლის მიხედვით ბაზა ამოწმებს (RLS), არა ბრაუზერი.
- დროებით პაროლს გასცემს მენეჯერი, დირექტორი ან ადმინი: „მომხმარებლები“ → გასაღების ღილაკი. პირველი შესვლისას თანამშრომელი საკუთარს აყენებს.
- 5 არასწორი მცდელობა ანგარიშს 15 წუთით კეტავს. ახალი შესვლა ძველ სესიას აუქმებს.

### მოქმედ ბაზაზე გაშვება

თანმიმდევრობა მნიშვნელოვანია: მიგრაციის შემდეგ აპის ძველი ვერსია მონაცემებს ვეღარ კითხულობს.

1. Supabase → Authentication → Sign In / Providers: „Allow new users to sign up“ გამორთეთ.
2. გაუშვით მიგრაციები რიგით: `20270101163915_auth_and_role_based_access.sql`, `20270101175246_child_mother_father.sql`, `20270101182358_manager_plan_by_child.sql`, `20270101182430_leaver_access_until_next_month_end.sql`, `20270101182431_bonus_orders.sql`, `20270101190019_deviation_decisions.sql`, `20270101194622_presentations.sql`, `20270101200517_month_closing.sql`, `20270102114228_tariff_requests.sql`, `20270102115701_payroll.sql`. (OpenHouse-ზე ყველა გაშვებულია, 01.01.2027.)
3. გამოაქვეყნეთ სამივე ფუნქცია: `supabase functions deploy login admin-users civil-registry-person-lookup`.
4. პირველი ადმინი: გაიგეთ მისი `id` ცხრილიდან `employees`, მერე Authentication → Users → Add user,
   ელფოსტა `<id>@login.openhouse.internal`, პაროლი თვითონ ადმინმა ჩაწეროს, „Auto Confirm User“ ჩართული. შემდეგ:

   ```sql
   update public.employees e set auth_user_id = u.id, must_change_password = false
   from auth.users u
   where u.email = e.id || '@login.openhouse.internal' and e.role = 'admin';
   ```

5. გამოაქვეყნეთ აპის ახალი ვერსია. დანარჩენ თანამშრომლებს პაროლს ადმინი აპიდან გასცემს.
