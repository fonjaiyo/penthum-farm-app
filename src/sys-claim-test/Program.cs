using sys_claim_test.Models;
using sys_claim_test.Services;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddOpenApi();
builder.Services.AddScoped<UserService>();

var app = builder.Build();

if (app.Environment.IsDevelopment())
{
    app.MapOpenApi();
}

app.MapPost("/api/auth/login", async (LoginRequest request, UserService userService) =>
{
    var user = await userService.ValidateLoginAsync(request.UserName, request.Password);
    return user is null
        ? Results.Unauthorized()
        : Results.Ok(new { message = "Login success", user });
});

app.MapGet("/api/users/departments", async (UserService userService) =>
{
    var departments = await userService.GetDepartmentsAsync();
    return Results.Ok(departments);
});

app.MapGet("/api/users", async (string? userLogin, string? fullName, long? deptId, UserService userService) =>
{
    var users = await userService.GetUsersAsync(userLogin, fullName, deptId);
    return Results.Ok(users);
});

app.UseStaticFiles();
app.Run();
