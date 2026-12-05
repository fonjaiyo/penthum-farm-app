namespace sys_claim_test.Models;

public class ClaimItem
{
    public int Id { get; set; }
    public string ClaimCode { get; set; } = string.Empty;
    public string Title { get; set; } = string.Empty;
    public decimal Amount { get; set; }
}