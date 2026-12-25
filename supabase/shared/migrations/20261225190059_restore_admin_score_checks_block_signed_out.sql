-- Same function bodies as 00007_audit_fixes.sql in the repo, which live was missing.
CREATE OR REPLACE FUNCTION admin_approve_submission(
  p_org_id uuid,
  p_schedule_id uuid,
  p_submission_id uuid,
  p_approved_by uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_sub submissions%ROWTYPE;
  v_match_id uuid;
  v_caller_profile_id uuid;
  v_caller_role text;
BEGIN
  -- Verify caller is an admin of the org
  SELECT p.id, m.role INTO v_caller_profile_id, v_caller_role
  FROM profiles p
  JOIN memberships m ON m.profile_id = p.id
  WHERE p.auth_user_id = auth.uid()
    AND m.org_id = p_org_id;

  IF v_caller_profile_id IS NULL OR v_caller_role != 'admin' THEN
    RETURN jsonb_build_object('status', 'error', 'message', 'Only admins can approve submissions');
  END IF;

  IF v_caller_profile_id != p_approved_by THEN
    RETURN jsonb_build_object('status', 'error', 'message', 'Caller identity mismatch');
  END IF;

  -- Get the chosen submission
  SELECT * INTO v_sub
  FROM submissions
  WHERE id = p_submission_id
    AND schedule_id = p_schedule_id
    AND org_id = p_org_id;

  IF v_sub.id IS NULL THEN
    RETURN jsonb_build_object('status', 'error', 'message', 'Submission not found');
  END IF;

  -- Check no match already exists
  IF EXISTS (SELECT 1 FROM matches WHERE schedule_id = p_schedule_id) THEN
    RETURN jsonb_build_object('status', 'error', 'message', 'Match already exists');
  END IF;

  -- Create match from the chosen submission
  INSERT INTO matches (org_id, season_id, schedule_id, home_score, away_score, matchups, approved, marked_played, approved_by)
  VALUES (v_sub.org_id, v_sub.season_id, v_sub.schedule_id, v_sub.home_score, v_sub.away_score, v_sub.matchups, true, true, p_approved_by)
  RETURNING id INTO v_match_id;

  -- Delete all submissions for this schedule entry
  DELETE FROM submissions WHERE schedule_id = p_schedule_id AND org_id = p_org_id;

  RETURN jsonb_build_object('status', 'approved', 'match_id', v_match_id);
END;
$$;

CREATE OR REPLACE FUNCTION admin_reject_submissions(
  p_org_id uuid,
  p_schedule_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count integer;
  v_caller_role text;
BEGIN
  -- Verify caller is an admin of the org
  SELECT m.role INTO v_caller_role
  FROM profiles p
  JOIN memberships m ON m.profile_id = p.id
  WHERE p.auth_user_id = auth.uid()
    AND m.org_id = p_org_id;

  IF v_caller_role IS NULL OR v_caller_role != 'admin' THEN
    RETURN jsonb_build_object('status', 'error', 'message', 'Only admins can reject submissions');
  END IF;

  DELETE FROM submissions
  WHERE schedule_id = p_schedule_id
    AND org_id = p_org_id;

  GET DIAGNOSTICS v_count = ROW_COUNT;

  RETURN jsonb_build_object('status', 'rejected', 'deleted_count', v_count);
END;
$$;

-- Signed-out callers can no longer reach these at all.
REVOKE EXECUTE ON FUNCTION public.admin_approve_submission(uuid, uuid, uuid, uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_reject_submissions(uuid, uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.create_org_with_admin(uuid, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_approve_submission(uuid, uuid, uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.admin_reject_submissions(uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.create_org_with_admin(uuid, text, text, text, text) TO authenticated, service_role;
