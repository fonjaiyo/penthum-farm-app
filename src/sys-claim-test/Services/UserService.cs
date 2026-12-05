using Microsoft.Data.SqlClient;
using sys_claim_test.Models;

namespace sys_claim_test.Services;

public class UserService
{
    private readonly string _connectionString;

    public UserService(IConfiguration configuration)
    {
        _connectionString = configuration.GetConnectionString("SysClaimTestDb")
            ?? throw new InvalidOperationException("Missing connection string 'SysClaimTestDb'.");
    }

    public async Task<UserSummaryDto?> ValidateLoginAsync(string userName, string password)
    {
        const string sql = @"
            SELECT TOP 1
                u.UserID,
                ISNULL(u.UserName, '') AS UserName,
                LTRIM(RTRIM(CONCAT(ISNULL(u.FirstName, ''), ' ', ISNULL(u.LastName, '')))) AS FullName,
                ISNULL(u.Email, '') AS Email,
                u.SectionID,
                ISNULL(s.SectionName, '') AS SectionName,
                s.DeptID,
                ISNULL(d.DeptName, '') AS DepartmentName,
                ISNULL(u.ApproveCode, '') AS ApproveCode
            FROM [dbo].[UserLogin] u
            LEFT JOIN [dbo].[Section] s ON u.SectionID = s.SectionID
            LEFT JOIN [dbo].[Department] d ON s.DeptID = d.DeptID
            WHERE u.UserName = @UserName
              AND u.Password = @Password;";

        await using var conn = new SqlConnection(_connectionString);
        await using var cmd = new SqlCommand(sql, conn);
        cmd.Parameters.AddWithValue("@UserName", userName.Trim());
        cmd.Parameters.AddWithValue("@Password", password);

        await conn.OpenAsync();
        await using var reader = await cmd.ExecuteReaderAsync();
        if (!await reader.ReadAsync())
            return null;

        return MapUserSummary(reader);
    }

    public async Task<List<DepartmentOptionDto>> GetDepartmentsAsync()
    {
        const string sql = @"
            SELECT DeptID, ISNULL(DeptName, '') AS DeptName
            FROM [dbo].[Department]
            ORDER BY ISNULL(Order_By, 999), DeptName;";

        var list = new List<DepartmentOptionDto>();
        await using var conn = new SqlConnection(_connectionString);
        await using var cmd = new SqlCommand(sql, conn);

        await conn.OpenAsync();
        await using var reader = await cmd.ExecuteReaderAsync();
        while (await reader.ReadAsync())
        {
            list.Add(new DepartmentOptionDto
            {
                DeptID = reader.GetInt64(reader.GetOrdinal("DeptID")),
                DeptName = reader.GetString(reader.GetOrdinal("DeptName"))
            });
        }

        return list;
    }

    public async Task<List<UserSummaryDto>> GetUsersAsync(string? userLogin, string? fullName, long? deptId)
    {
        const string sql = @"
            SELECT
                u.UserID,
                ISNULL(u.UserName, '') AS UserName,
                LTRIM(RTRIM(CONCAT(ISNULL(u.FirstName, ''), ' ', ISNULL(u.LastName, '')))) AS FullName,
                ISNULL(u.Email, '') AS Email,
                u.SectionID,
                ISNULL(s.SectionName, '') AS SectionName,
                s.DeptID,
                ISNULL(d.DeptName, '') AS DepartmentName,
                ISNULL(u.ApproveCode, '') AS ApproveCode
            FROM [dbo].[UserLogin] u
            LEFT JOIN [dbo].[Section] s ON u.SectionID = s.SectionID
            LEFT JOIN [dbo].[Department] d ON s.DeptID = d.DeptID
            WHERE (@UserLogin IS NULL OR @UserLogin = '' OR u.UserName LIKE '%' + @UserLogin + '%')
              AND (
                    @FullName IS NULL OR @FullName = ''
                    OR CONCAT(ISNULL(u.FirstName, ''), ' ', ISNULL(u.LastName, '')) LIKE '%' + @FullName + '%'
                  )
              AND (@DeptId IS NULL OR s.DeptID = @DeptId)
            ORDER BY u.UserID;";

        var list = new List<UserSummaryDto>();
        await using var conn = new SqlConnection(_connectionString);
        await using var cmd = new SqlCommand(sql, conn);
        cmd.Parameters.AddWithValue("@UserLogin", (object?)userLogin?.Trim() ?? DBNull.Value);
        cmd.Parameters.AddWithValue("@FullName", (object?)fullName?.Trim() ?? DBNull.Value);
        cmd.Parameters.AddWithValue("@DeptId", (object?)deptId ?? DBNull.Value);

        await conn.OpenAsync();
        await using var reader = await cmd.ExecuteReaderAsync();
        while (await reader.ReadAsync())
        {
            list.Add(MapUserSummary(reader));
        }

        return list;
    }

    private static UserSummaryDto MapUserSummary(SqlDataReader reader)
    {
        return new UserSummaryDto
        {
            UserID = reader.GetInt64(reader.GetOrdinal("UserID")),
            UserName = reader.GetString(reader.GetOrdinal("UserName")),
            FullName = reader.GetString(reader.GetOrdinal("FullName")),
            Email = reader.GetString(reader.GetOrdinal("Email")),
            SectionID = reader.IsDBNull(reader.GetOrdinal("SectionID"))
                ? null
                : reader.GetInt64(reader.GetOrdinal("SectionID")),
            SectionName = reader.GetString(reader.GetOrdinal("SectionName")),
            DeptID = reader.IsDBNull(reader.GetOrdinal("DeptID"))
                ? null
                : reader.GetInt64(reader.GetOrdinal("DeptID")),
            DepartmentName = reader.GetString(reader.GetOrdinal("DepartmentName")),
            ApproveCode = reader.GetString(reader.GetOrdinal("ApproveCode"))
        };
    }
}