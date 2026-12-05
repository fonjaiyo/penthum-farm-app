namespace sys_claim_test.Models;

public class LoginRequest
{
    public string UserName { get; set; } = string.Empty;
    public string Password { get; set; } = string.Empty;
}

public class UserSummaryDto
{
    public long UserID { get; set; }
    public string UserName { get; set; } = string.Empty;
    public string FullName { get; set; } = string.Empty;
    public string Email { get; set; } = string.Empty;
    public long? SectionID { get; set; }
    public string SectionName { get; set; } = string.Empty;
    public long? DeptID { get; set; }
    public string DepartmentName { get; set; } = string.Empty;
    public string ApproveCode { get; set; } = string.Empty;
}

public class DepartmentOptionDto
{
    public long DeptID { get; set; }
    public string DeptName { get; set; } = string.Empty;
}