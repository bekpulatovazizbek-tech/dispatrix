-- Migration: add order validation function and trigger (idempotent)

-- Create or replace the validation function
CREATE OR REPLACE FUNCTION private.validate_order_tenant()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  -- Ensure the order belongs to a company the user is a member of
  IF NOT private.is_company_member(NEW.company_id) THEN
    RAISE EXCEPTION 'User not member of the company';
  END IF;
  RETURN NEW;
END;
$$;

-- Drop existing trigger if it exists to avoid duplicate errors
DROP TRIGGER IF EXISTS orders_validate_tenant ON public.orders;

-- Create the trigger that uses the validation function
CREATE TRIGGER orders_validate_tenant
BEFORE INSERT OR UPDATE OF company_id, customer_id
ON public.orders
FOR EACH ROW EXECUTE FUNCTION private.validate_order_tenant();
